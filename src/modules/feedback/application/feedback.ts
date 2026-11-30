import { formatWait, type RateRule } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { answerNpsInput } from "../domain/nps";
import type { FeedbackDeps, Viewer } from "./ports";

/** One question per use at most, but a tap can be retried: 60 an hour per account is far above real use. */
export const NPS_ANSWER_RULE = { bucket: "nps_answer.account", limit: 60, windowSeconds: 3600 } satisfies RateRule;

/**
 * D152: the member answers "would you recommend this store?". Ownership, kind and once-only are checked by
 * `app.answer_nps` inside its own transaction; the score is never tied to the account in the audit log.
 */
export async function answerNps(deps: FeedbackDeps, viewer: Viewer, raw: Record<string, string>): Promise<Result<{ score: number }>> {
  const parsed = answerNpsInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: NPS_ANSWER_RULE, key: viewer.accountId }]);
  if (!verdict.allowed) {
    return fail("RATE_LIMITED", { message: `Muitas operações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  }
  const outcome = await deps.store.answer(viewer, parsed.data.notificationId, parsed.data.score);
  if (outcome === "answered") return fail("CONFLICT", { message: "Você já respondeu esta pergunta." });
  if (outcome === "not_found") return fail("NOT_FOUND", { message: "Esta pergunta não está mais disponível." });
  return ok({ score: parsed.data.score });
}
