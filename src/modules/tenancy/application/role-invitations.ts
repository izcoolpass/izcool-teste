import { RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { invitationIdInput, revokeInviteInput, type InvitationRole } from "../domain/role-invitation";
import type { InvitationActor, RoleInvitationDeps } from "./role-invitation-ports";
import type { TenancyActor } from "./ports";

const GONE = "Este convite não está mais disponível.";
const EXPIRED = "Este convite venceu. Peça um novo a quem convidou você.";

/** Accept and decline are paced per account: both write, and both reveal whether an id exists. */
async function paced(deps: RoleInvitationDeps, actor: InvitationActor): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.roleInvitationAccount, key: actor.accountId }]);
  if (verdict.allowed) return null;
  await deps.events.record({ kind: "rate_limit.role_invitation", severity: "warning", statusCode: 429, actorAccountId: actor.accountId, ip: actor.requestIp });
  return fail("RATE_LIMITED", { retryAfterSeconds: verdict.retryAfterSeconds });
}

/** D175 — the invited person accepts: only now is the role written. The invitation must be theirs, pending and not expired. */
export async function acceptRoleInvitation(deps: RoleInvitationDeps, actor: InvitationActor, raw: { invitationId: string }): Promise<Result<{ role: InvitationRole; scopeName: string }>> {
  const parsed = invitationIdInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await paced(deps, actor);
  if (limited) return limited;
  const outcome = await deps.store.accept(parsed.data.invitationId, actor);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: GONE });
  if (outcome === "expired") return fail("PRECONDITION_FAILED", { message: EXPIRED });
  return ok(outcome);
}

/** D175 — the invited person declines; nothing is granted. */
export async function declineRoleInvitation(deps: RoleInvitationDeps, actor: InvitationActor, raw: { invitationId: string }): Promise<Result<{ declined: true }>> {
  const parsed = invitationIdInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await paced(deps, actor);
  if (limited) return limited;
  if ((await deps.store.decline(parsed.data.invitationId, actor)) === "not_found") return fail("NOT_FOUND", { message: GONE });
  return ok({ declined: true });
}

/** D175 — the super admin renews a pending invitation (expired too) with a new mail. */
export async function resendRoleInvitation(deps: RoleInvitationDeps, actor: TenancyActor, raw: { invitationId: string }): Promise<Result<{ queued: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = invitationIdInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  if ((await deps.store.resend(parsed.data.invitationId, actor)) === "not_pending") return fail("PRECONDITION_FAILED", { message: "Este convite não está mais esperando resposta." });
  deps.outbox.deliverSoon();
  return ok({ queued: true });
}

/**
 * D175 — the super admin takes back a pending invitation, or the role of a person who never activated
 * the account. A person with an active account who holds the role is never touched.
 */
export async function revokeInvite(deps: RoleInvitationDeps, actor: TenancyActor, raw: { scope: string; scopeId: string; accountId: string }): Promise<Result<{ revoked: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = revokeInviteInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { scope, scopeId, accountId } = parsed.data;
  if ((await deps.store.revoke(scope, scopeId, accountId, actor)) === "not_pending") return fail("PRECONDITION_FAILED", { message: "Esta pessoa não tem um convite esperando resposta." });
  return ok({ revoked: true });
}
