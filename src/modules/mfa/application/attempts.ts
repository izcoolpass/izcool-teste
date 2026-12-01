import { RATE_LIMITS, formatWait } from "@/modules/security";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { parseTotpCode } from "../domain/codes";
import type { MfaActor, MfaDeps, MfaRequest } from "./ports";

export const INVALID_CODE = "Código inválido.";
const VERIFY_PATH = "/admin/verificacao";

type Via = "totp" | "recovery" | "enroll";
type LockReason = "attempts" | "daily_misses" | "limiter_unavailable";

async function lockEvent(deps: Pick<MfaDeps, "events">, actor: MfaActor, request: MfaRequest, reason: LockReason): Promise<void> {
  await deps.events.record({
    kind: "auth.mfa_locked",
    // An outage of the limiter is not an attack: it refuses (fails closed) but does not page anyone.
    severity: reason === "limiter_unavailable" ? "warning" : "critical",
    statusCode: 429,
    actorAccountId: actor.accountId,
    ip: request.ip,
    userAgent: request.userAgent,
    path: VERIFY_PATH,
    metadata: { reason },
  });
}

/**
 * One try at a code (TOTP, recovery or "new codes"). First the day's wrong-code budget is read (10 wrong
 * codes in 24 h lock until the window passes, which closes the slow guesser's way out), then the
 * 15-minute budget is spent. Both fail closed. Returns the refusal, or null to go on.
 */
export async function spendAttempt(deps: Pick<MfaDeps, "limiter" | "events">, actor: MfaActor, request: MfaRequest): Promise<Result<never> | null> {
  const key = actor.accountId;
  const misses = await deps.limiter.peek([{ rule: RATE_LIMITS.mfaMissAccount, key }], { failClosed: true });
  if (!misses.allowed) {
    await lockEvent(deps, actor, request, misses.unavailable ? "limiter_unavailable" : "daily_misses");
    return fail("RATE_LIMITED", {
      message: `Muitos códigos errados hoje. Por segurança, aguarde ${formatWait(misses.retryAfterSeconds)} e tente de novo.`,
      retryAfterSeconds: misses.retryAfterSeconds,
    });
  }
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.mfaVerifyAccount, key }], { failClosed: true });
  if (verdict.allowed) return null;
  await lockEvent(deps, actor, request, verdict.unavailable ? "limiter_unavailable" : "attempts");
  return fail("RATE_LIMITED", {
    message: `Muitas tentativas seguidas. Por segurança, aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`,
    retryAfterSeconds: verdict.retryAfterSeconds,
  });
}

/** A wrong code: a warning event, and one hit on the daily wrong-code budget (past it, the lock is critical). */
export async function recordMiss(deps: Pick<MfaDeps, "events" | "limiter">, actor: MfaActor, request: MfaRequest, via: Via): Promise<void> {
  await deps.events.record({
    kind: "auth.mfa_failed", severity: "warning", statusCode: 401, actorAccountId: actor.accountId, ip: request.ip, userAgent: request.userAgent, path: VERIFY_PATH, metadata: { via },
  });
  const misses = await deps.limiter.hit([{ rule: RATE_LIMITS.mfaMissAccount, key: actor.accountId }], { failClosed: true });
  if (!misses.allowed && !misses.unavailable) await lockEvent(deps, actor, request, "daily_misses");
}

/** The 6-digit code against the account's verified TOTP factor(s); success upgrades the session to aal2. */
export async function checkTotp(deps: MfaDeps, actor: MfaActor, request: MfaRequest, rawCode: string): Promise<Result<true>> {
  const code = parseTotpCode(rawCode);
  if (!code) return fail("VALIDATION_FAILED", { fields: { code: [INVALID_CODE] } });
  const locked = await spendAttempt(deps, actor, request);
  if (locked) return locked;

  const factors = await deps.session.factors();
  if (!factors) return fail("UNAVAILABLE");
  if (factors.verified.length === 0) return fail("PRECONDITION_FAILED", { message: "Cadastre o app autenticador antes de continuar." });

  let invalid = false;
  for (const factor of factors.verified) {
    const outcome = await deps.session.verify(factor.id, code);
    if (outcome === "ok") return ok(true);
    if (outcome === "invalid") invalid = true;
  }
  if (!invalid) return fail("UNAVAILABLE");
  await recordMiss(deps, actor, request, "totp");
  return fail("VALIDATION_FAILED", { fields: { code: [INVALID_CODE] } });
}
