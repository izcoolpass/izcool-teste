import type { RateLimiter } from "@/modules/security";

/** The signed-in account; the question belongs to the ACCOUNT, whatever profile is active. */
export interface Viewer {
  accountId: string;
  requestIp?: string | null;
}

/** `answered`: the question already has a score. `not_found`: not this account's, not an NPS question, or unknown. */
export type AnswerOutcome = "ok" | "answered" | "not_found";

export interface FeedbackStore {
  /** One transaction in the database (app.answer_nps): ownership guard, score, notice marked read. */
  answer(viewer: Viewer, notificationId: string, score: number): Promise<AnswerOutcome>;
}

export interface FeedbackDeps {
  store: FeedbackStore;
  limiter: RateLimiter;
}
