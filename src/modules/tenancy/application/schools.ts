import { z } from "zod";
import { DEMO_EMAIL_ONLY, isDemoEmail } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { createSchoolInput, SCHOOL_STATUSES, SCHOOL_TRANSITIONS } from "../domain/school";
import { correctInvitedEmail } from "./email-correction";
import type { TenancyActor, TenancyDeps } from "./ports";

/**
 * US1.1 — a customer goes live in one step. Only the Auth user creation happens outside the
 * transaction, and it is idempotent (an unconfirmed user is reused on retry). The invite email is
 * delivered from the outbox after commit, so a failed school never emails anyone. The operator
 * never sees a link (D71).
 */
export async function createSchool(deps: TenancyDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ schoolId: string }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = createSchoolInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;
  if (deps.demo && !isDemoEmail(input.coordinatorEmail)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { coordinatorEmail: [DEMO_EMAIL_ONLY] } }); // D121

  const conflicts = await deps.store.findConflicts(input);
  if (Object.keys(conflicts).length > 0) return fail("CONFLICT", { message: "Alguns dados já estão em uso por outra escola.", fields: conflicts });

  const existing = await deps.store.accountByEmail(input.coordinatorEmail);
  if (existing?.status === "suspended") {
    return fail("VALIDATION_FAILED", { fields: { coordinatorEmail: ["Esta conta está suspensa. Use outro e-mail ou reative a conta."] } });
  }
  const accountId = existing?.id ?? (await deps.authUsers.ensureUser(input.coordinatorEmail, input.coordinatorName));
  if (!accountId) return fail("UNAVAILABLE", { message: "Não foi possível preparar o acesso do coordenador agora. Tente de novo em instantes." });

  const created = await deps.store.createSchool(input, { accountId, isNew: !existing, needsInvite: existing?.status !== "active" }, actor);
  // A concurrent creation can still win the unique slug/prefix race: same field errors as above.
  if ("conflicts" in created) return fail("CONFLICT", { message: "Alguns dados já estão em uso por outra escola.", fields: created.conflicts });
  deps.outbox.deliverSoon();
  return ok(created);
}

const statusInput = z.object({
  schoolId: z.uuid(),
  status: z.enum(SCHOOL_STATUSES),
  reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280),
});

/** Commercial lifecycle (trial → active → suspended/cancelled), audited with a reason. */
export async function changeSchoolStatus(deps: TenancyDeps, actor: TenancyActor, raw: { schoolId: string; status: string; reason: string }): Promise<Result<{ status: string }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = statusInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.store.setSchoolStatus(parsed.data.schoolId, parsed.data.status, parsed.data.reason, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "invalid_transition") return fail("PRECONDITION_FAILED", { message: "Essa mudança de situação não é permitida." });
  return ok({ status: parsed.data.status });
}

export function allowedTransitions(status: keyof typeof SCHOOL_TRANSITIONS) {
  return SCHOOL_TRANSITIONS[status];
}

const resendInput = z.object({ schoolId: z.uuid(), accountId: z.uuid() });

/** Re-sends the coordinator's invite by email (never shown on screen, D71). */
export async function resendCoordinatorInvite(deps: TenancyDeps, actor: TenancyActor, raw: z.input<typeof resendInput>): Promise<Result<{ queued: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = resendInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.store.requeueInvite(parsed.data.schoolId, parsed.data.accountId, actor);
  if (outcome === "not_invited") return fail("PRECONDITION_FAILED", { message: "Esta pessoa já ativou a conta. Ela pode usar \"Esqueci minha senha\"." });
  deps.outbox.deliverSoon();
  return ok({ queued: true });
}

const correctEmailInput = z.object({
  schoolId: z.uuid(),
  accountId: z.uuid(),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Informe um e-mail válido.")),
});

/** D113 - fixes a mistyped coordinator email before the account is activated (see `correctInvitedEmail`). */
export async function correctCoordinatorEmail(deps: TenancyDeps, actor: TenancyActor, raw: z.input<typeof correctEmailInput>): Promise<Result<{ queued: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = correctEmailInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { schoolId, accountId, email } = parsed.data;
  return correctInvitedEmail({
    deps: { ...deps, accountByEmail: deps.store.accountByEmail },
    accountId,
    email,
    sharedMessage: "Esta conta também tem acesso em outra escola ou loja. Fale com o suporte técnico para corrigir o e-mail.",
    current: () => deps.store.invitedCoordinator(schoolId, accountId),
    replace: () => deps.store.replaceCoordinatorEmail(schoolId, accountId, email, actor),
  });
}
