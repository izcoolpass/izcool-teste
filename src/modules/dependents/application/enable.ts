import { formatWait, RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { setDependentsEnabledInput } from "../domain/dependent";
import type { EnableDeps, PlatformActor } from "./ports";

/**
 * D144 — only the super admin turns dependents on or off for an institution, with a reason of at least
 * 10 characters. One transaction holds the update and its audit row (`support.school_update`, so the
 * change shows in the institution's "Alterações" card).
 */
export async function setDependentsEnabled(deps: EnableDeps, actor: PlatformActor, raw: Record<string, string>): Promise<Result<{ enabled: boolean }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = setDependentsEnabledInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.supportActionAdmin, key: actor.accountId }]);
  if (!verdict.allowed) {
    return fail("RATE_LIMITED", { message: `Muitas operações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  }
  const { schoolId, enabled, reason } = parsed.data;
  const outcome = await deps.store.set(schoolId, enabled, reason, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "unchanged") return fail("PRECONDITION_FAILED", { message: "Nada mudou." });
  return ok({ enabled });
}
