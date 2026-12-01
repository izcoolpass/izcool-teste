import { describe, expect, it, vi } from "vitest";
import { answerNps, NPS_ANSWER_RULE } from "@/modules/feedback/application/feedback";
import type { FeedbackDeps } from "@/modules/feedback/application/ports";
import { answerNpsInput, NPS_SCORES } from "@/modules/feedback/domain/nps";

const ACCOUNT = "00000000-0000-4000-8000-000000000001";
const NOTICE = "00000000-0000-4000-8000-0000000000aa";

describe("answerNpsInput", () => {
  it("offers the eleven notes 0 to 10", () => {
    expect(NPS_SCORES).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("takes whole numbers 0 to 10 from the form text and nothing else", () => {
    expect(answerNpsInput.safeParse({ notificationId: NOTICE, score: "0" })).toMatchObject({ success: true, data: { score: 0 } });
    expect(answerNpsInput.safeParse({ notificationId: NOTICE, score: "10" })).toMatchObject({ success: true, data: { score: 10 } });
    for (const score of ["", "11", "-1", "5.5", "1e1", " 7", "07", "abc"]) {
      expect(answerNpsInput.safeParse({ notificationId: NOTICE, score }).success, score).toBe(false);
    }
    expect(answerNpsInput.safeParse({ notificationId: "not-a-uuid", score: "5" }).success).toBe(false);
    expect(answerNpsInput.safeParse({ score: "5" }).success).toBe(false);
  });
});

describe("answerNps", () => {
  const hit = vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 }));
  const deps = (answer: FeedbackDeps["store"]["answer"], limiter: FeedbackDeps["limiter"] = { hit }): FeedbackDeps => ({ store: { answer }, limiter });
  const viewer = { accountId: ACCOUNT };

  it("validates before touching the limiter or the database", async () => {
    const answer = vi.fn();
    hit.mockClear();
    const result = await answerNps(deps(answer), viewer, { notificationId: NOTICE, score: "12" });
    expect(result).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { score: expect.any(Array) } } });
    expect(hit).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
  });

  it("spends the account's budget and returns the score on success", async () => {
    const answer = vi.fn(async () => "ok" as const);
    const result = await answerNps(deps(answer), viewer, { notificationId: NOTICE, score: "9" });
    expect(hit).toHaveBeenCalledWith([{ rule: NPS_ANSWER_RULE, key: ACCOUNT }]);
    expect(answer).toHaveBeenCalledWith(viewer, NOTICE, 9);
    expect(result).toEqual({ success: true, data: { score: 9 } });
  });

  it("maps 'already answered' to CONFLICT and 'not the caller's or unknown' to NOT_FOUND", async () => {
    expect(await answerNps(deps(async () => "answered"), viewer, { notificationId: NOTICE, score: "9" })).toMatchObject({ success: false, error: { code: "CONFLICT" } });
    expect(await answerNps(deps(async () => "not_found"), viewer, { notificationId: NOTICE, score: "9" })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("answers RATE_LIMITED with the wait and does not read the database", async () => {
    const answer = vi.fn();
    const limited = deps(answer, { hit: async () => ({ allowed: false, retryAfterSeconds: 90 }) });
    expect(await answerNps(limited, viewer, { notificationId: NOTICE, score: "9" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 90 } });
    expect(answer).not.toHaveBeenCalled();
  });
});
