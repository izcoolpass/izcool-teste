import { z } from "zod";
import { RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { generateRecoveryCodes, parseTotpCode } from "../domain/codes";
import { checkTotp, INVALID_CODE, recordMiss, spendAttempt } from "./attempts";
import { basePathOf, type EnrollmentStart, type MfaActor, type MfaDeps, type MfaRequest } from "./ports";

const confirmInput = z.object({ factorId: z.uuid(), code: z.string().max(20) });

/**
 * First access: leftovers of an abandoned enrollment go first (Auth caps the factors per user), then a
 * fresh TOTP factor is created and its QR code and secret are returned. Refused when one is active.
 */
export async function startEnrollment(deps: MfaDeps, actor: MfaActor): Promise<Result<EnrollmentStart>> {
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.mfaEnrollAccount, key: actor.accountId }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { retryAfterSeconds: verdict.retryAfterSeconds });

  const factors = await deps.session.factors();
  if (!factors) return fail("UNAVAILABLE");
  if (factors.verified.length > 0) return fail("PRECONDITION_FAILED", { message: "A verificação em duas etapas já está ativa nesta conta." });
  for (const leftover of factors.unverified) await deps.session.removeUnverified(leftover.id);

  const started = await deps.session.enroll();
  return started ? ok(started) : fail("UNAVAILABLE");
}

/**
 * The first code proves the app was set up: the factor becomes verified, the session aal2, and ten
 * recovery codes are born (shown once; only their digests are stored, with the audit row).
 */
export async function confirmEnrollment(deps: MfaDeps, actor: MfaActor, raw: z.input<typeof confirmInput>, request: MfaRequest): Promise<Result<{ recoveryCodes: string[] }>> {
  const parsed = confirmInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const code = parseTotpCode(parsed.data.code);
  if (!code) return fail("VALIDATION_FAILED", { fields: { code: [INVALID_CODE] } });
  const locked = await spendAttempt(deps, actor, request);
  if (locked) return locked;

  // The factor must be this admin's own unfinished one: never confirm over an active factor.
  const factors = await deps.session.factors();
  if (!factors) return fail("UNAVAILABLE");
  if (factors.verified.length > 0 || !factors.unverified.some((f) => f.id === parsed.data.factorId)) {
    return fail("PRECONDITION_FAILED", { message: "Esse cadastro não vale mais. Recarregue a página e gere um novo QR code." });
  }

  const outcome = await deps.session.verify(parsed.data.factorId, code);
  if (outcome === "invalid") {
    await recordMiss(deps, actor, request, "enroll");
    return fail("VALIDATION_FAILED", { fields: { code: [INVALID_CODE] } });
  }
  if (outcome === "failed") return fail("UNAVAILABLE");

  const recoveryCodes = generateRecoveryCodes(deps.randomBytes);
  await deps.store.enable(actor.accountId, recoveryCodes.map((c) => deps.digest(c)), request.ip);
  await deps.events.record({ kind: "account.mfa_enabled", severity: "critical", actorAccountId: actor.accountId, ip: request.ip, userAgent: request.userAgent, path: `${basePathOf(request)}/ativar` });
  return ok({ recoveryCodes });
}

/** "Gerar novos códigos": needs a valid current code, replaces every old code, audited. */
export async function regenerateRecoveryCodes(deps: MfaDeps, actor: MfaActor, raw: { code: string }, request: MfaRequest): Promise<Result<{ recoveryCodes: string[] }>> {
  const checked = await checkTotp(deps, actor, request, raw.code ?? "");
  if (!checked.success) return checked;
  const recoveryCodes = generateRecoveryCodes(deps.randomBytes);
  await deps.store.regenerate(actor.accountId, recoveryCodes.map((c) => deps.digest(c)), request.ip);
  await deps.events.record({ kind: "account.mfa_codes_regenerated", actorAccountId: actor.accountId, ip: request.ip, userAgent: request.userAgent, path: basePathOf(request) });
  return ok({ recoveryCodes });
}
