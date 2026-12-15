import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { PARTNER_ADMIN_TARGETS, PARTNER_STATUSES, type PartnerStatus } from "../domain/partner-status";

export interface PartnerStatusStore {
  currentStatus(partnerId: string): Promise<PartnerStatus | null>;
  /** Calls `app.set_partner_status` as the admin's session: the DB re-checks super admin + reason and audits. A blocked store with nobody in charge stays blocked (D165). */
  setStatus(partnerId: string, status: PartnerStatus, reason: string): Promise<"ok" | "owner_required">;
}

const input = z.object({
  partnerId: z.uuid(),
  status: z.enum(PARTNER_STATUSES),
  reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280),
});

/**
 * US1.2 — pausing or blocking stops the store at every counter and hides it from every catalog at
 * once (RLS and the verdict read the partner status). Before/after + reason are audited in SQL.
 */
export async function changePartnerStatus(store: PartnerStatusStore, actor: { isSuperAdmin: boolean }, raw: { partnerId: string; status: string; reason: string }): Promise<Result<{ status: PartnerStatus }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const current = await store.currentStatus(parsed.data.partnerId);
  if (!current) return fail("NOT_FOUND");
  if (!PARTNER_ADMIN_TARGETS[current].includes(parsed.data.status)) {
    return fail("PRECONDITION_FAILED", { message: "Essa mudança de situação não é permitida." });
  }
  const outcome = await store.setStatus(parsed.data.partnerId, parsed.data.status, parsed.data.reason);
  if (outcome === "owner_required") {
    return fail("PRECONDITION_FAILED", { message: "A loja não tem um responsável com a conta ativa. Adicione uma pessoa em Responsáveis pela loja e espere ela ativar a conta." });
  }
  return ok({ status: parsed.data.status });
}
