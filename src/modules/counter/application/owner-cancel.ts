import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { formatWait, RATE_LIMITS, type RateLimiter, type SecurityEventSink } from "@/modules/security";
import type { Analytics } from "@/shared/domain/analytics";
import type { CancelOutcome, OwnerActor } from "./ports";

export interface OwnerCancelDeps {
  /** One transaction: re-checks the owner role, locks the use, returns quota, stock and courtesy, writes the audit. */
  cancel(ownerAccountId: string, partnerId: string, redemptionId: string, reason: string, requestIp: string | null): Promise<CancelOutcome>;
  limiter: RateLimiter;
  events: SecurityEventSink;
  analytics?: Analytics;
}

const input = z.object({ redemptionId: z.uuid(), reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280, "Use até 280 caracteres.") });

/** D147 (D67 exception) — the store owner cancels any approved use of the store, within 24 hours, with a reason. */
export async function cancelUseAsOwner(deps: OwnerCancelDeps, actor: OwnerActor, raw: { redemptionId: string; reason: string }): Promise<Result<{ cancelled: true }>> {
  if (!actor.partnerId) return fail("FORBIDDEN");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.ownerCancelAccount, key: actor.accountId }]);
  if (!verdict.allowed) {
    await deps.events.record({ kind: "rate_limit.owner_cancel", severity: "warning", statusCode: 429, actorAccountId: actor.accountId, ip: actor.requestIp });
    return fail("RATE_LIMITED", { message: `Muitos cancelamentos seguidos. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  }
  const outcome = await deps.cancel(actor.accountId, actor.partnerId, parsed.data.redemptionId, parsed.data.reason, actor.requestIp);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: "Este uso não está mais registrado nesta loja." });
  if (outcome === "too_late") return fail("PRECONDITION_FAILED", { message: "O cancelamento só vale até 24 horas depois do registro." });
  deps.analytics?.track("redemption_cancelled", {});
  return ok({ cancelled: true });
}
