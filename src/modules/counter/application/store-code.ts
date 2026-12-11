import { formatWait, RATE_LIMITS, type RateLimiter } from "@/modules/security";
import { formatAccessCode } from "@/shared/domain/counter-access";
import { fail, ok, type Result } from "@/shared/kernel/result";
import type { OwnerActor } from "./ports";

/**
 * D159 — the store's ONE activation code for the counter link, held by the store owner. Generating it again
 * replaces the old one and signs out every device of the store, in the same transaction, with its audit row.
 * The code is returned ONCE, formatted `XXXX-XXXX`; only HMAC(store ‖ code) is kept.
 */
export interface StoreCodeStore {
  /** ONE transaction: re-checks the owner role, replaces the digest, revokes every device of the store, writes the audit. */
  set(ownerAccountId: string, partnerId: string, digest: string, requestIp: string | null): Promise<{ devicesRevoked: number } | "not_found">;
  /** When the current code was generated (null = never), after the same owner check. */
  status(ownerAccountId: string, partnerId: string): Promise<{ setAt: string | null } | "not_found">;
}

export interface StoreCodeDeps {
  codes: StoreCodeStore;
  newCode(): string;
  /** HMAC(store ‖ normalised code): the same digest the link compares. */
  digest(partnerId: string, code: string): string;
  limiter: RateLimiter;
}

const NOT_OWNER = "Só o responsável da loja gera o código do balcão.";

export async function generateStoreCode(deps: StoreCodeDeps, actor: OwnerActor): Promise<Result<{ code: string; devicesRevoked: number }>> {
  if (!actor.partnerId) return fail("FORBIDDEN", { message: NOT_OWNER });
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.partnerWriteAccount, key: actor.accountId }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { message: `Muitas alterações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)}.`, retryAfterSeconds: verdict.retryAfterSeconds });
  const code = deps.newCode();
  const outcome = await deps.codes.set(actor.accountId, actor.partnerId, deps.digest(actor.partnerId, code), actor.requestIp);
  if (outcome === "not_found") return fail("FORBIDDEN", { message: NOT_OWNER });
  return ok({ code: formatAccessCode(code), devicesRevoked: outcome.devicesRevoked });
}

export async function storeCodeStatus(deps: StoreCodeDeps, actor: OwnerActor): Promise<Result<{ setAt: string | null }>> {
  if (!actor.partnerId) return fail("FORBIDDEN", { message: NOT_OWNER });
  const outcome = await deps.codes.status(actor.accountId, actor.partnerId);
  return outcome === "not_found" ? fail("FORBIDDEN", { message: NOT_OWNER }) : ok(outcome);
}
