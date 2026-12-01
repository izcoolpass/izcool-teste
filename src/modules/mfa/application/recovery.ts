import { fail, ok, type Result } from "@/shared/kernel/result";
import { normalizeRecoveryCode } from "../domain/codes";
import { recordMiss, spendAttempt } from "./attempts";
import type { MfaActor, MfaDeps, MfaRequest } from "./ports";

export const INVALID_RECOVERY_CODE = "Código de recuperação inválido ou já usado.";
export const ENROLL_PATH = "/admin/verificacao/ativar";

/**
 * Lost phone: a recovery code burns, every TOTP factor goes, the other codes are revoked, and the
 * admin enrolls a new factor (the session stays aal1 until then). Order matters: the code is spent
 * BEFORE the factors are touched, so a replayed request finds nothing to use.
 */
export async function recoverAccess(deps: MfaDeps, actor: MfaActor, raw: { code: string }, request: MfaRequest): Promise<Result<{ redirectTo: string }>> {
  const code = normalizeRecoveryCode(raw.code ?? "");
  if (!code) return fail("VALIDATION_FAILED", { fields: { code: [INVALID_RECOVERY_CODE] } });
  const locked = await spendAttempt(deps, actor, request);
  if (locked) return locked;

  if (!(await deps.store.consumeRecoveryCode(actor.accountId, deps.digest(code)))) {
    await recordMiss(deps, actor, request, "recovery");
    return fail("VALIDATION_FAILED", { fields: { code: [INVALID_RECOVERY_CODE] } });
  }
  if (!(await deps.adminAuth.deleteAllFactors(actor.accountId))) {
    return fail("UNAVAILABLE", { message: "Não foi possível remover o app antigo agora. Esse código foi usado: tente com outro código ou use o script de redefinição." });
  }
  await deps.store.revokeRecoveryCodes(actor.accountId, request.ip, actor.sessionId ?? null);
  await deps.events.record({
    kind: "account.mfa_recovered", severity: "critical", actorAccountId: actor.accountId, ip: request.ip, userAgent: request.userAgent, path: "/admin/verificacao/recuperar",
  });
  return ok({ redirectTo: ENROLL_PATH });
}
