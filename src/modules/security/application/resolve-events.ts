import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";

/** The super admin who marks events as checked (D118 screens are for that profile only). */
export interface ResolveActor {
  accountId: string;
  requestIp: string | null;
  isSuperAdmin: boolean;
}

export type ResolveScope = { kind: "one"; eventId: string } | { kind: "critical" };

export interface ResolveStore {
  /** One transaction as the admin's own session: marks the open events, audits once, returns how many were marked. */
  resolve(actor: ResolveActor, scope: ResolveScope, reason: string): Promise<number>;
}

export const RESOLVE_REASON_MIN = 10;
export const RESOLVE_REASON_MAX = 300;

const resolveInput = z
  .object({
    scope: z.enum(["one", "critical"], { error: "Escolha o que verificar." }),
    eventId: z.string().trim().optional(),
    reason: z
      .string()
      .trim()
      .min(RESOLVE_REASON_MIN, `Conte o que foi conferido, em pelo menos ${RESOLVE_REASON_MIN} caracteres.`)
      .max(RESOLVE_REASON_MAX, `No máximo ${RESOLVE_REASON_MAX} caracteres.`),
  })
  .refine((v) => v.scope !== "one" || z.uuid().safeParse(v.eventId).success, { path: ["eventId"], message: "Evento inválido." });

/**
 * "Já olhamos isso": marks security events as checked, with a reason that stays in the audit trail. A checked event
 * leaves the overview counters; a new occurrence of the same problem opens a NEW event (the dedupe only merges
 * into open ones), so a real recurrence is never hidden.
 */
export async function resolveSecurityEvents(store: ResolveStore, actor: ResolveActor, raw: { scope: string; eventId?: string; reason: string }): Promise<Result<{ resolved: number }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN", { message: "Só o administrador da plataforma verifica eventos de segurança." });
  const parsed = resolveInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { scope, eventId, reason } = parsed.data;
  const resolved = await store.resolve(actor, scope === "one" ? { kind: "one", eventId: eventId as string } : { kind: "critical" }, reason);
  if (resolved === 0) {
    return fail("PRECONDITION_FAILED", { message: scope === "one" ? "Este evento já estava verificado." : "Não há eventos críticos esperando verificação." });
  }
  return ok({ resolved });
}
