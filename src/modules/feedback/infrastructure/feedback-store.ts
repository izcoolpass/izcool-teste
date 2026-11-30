import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { AnswerOutcome, FeedbackStore } from "../application/ports";

/** Runs as the caller's own session: the session cannot read or write nps_responses, only call `app.answer_nps`. */
export const feedbackStore: FeedbackStore = {
  answer: (viewer, notificationId, score) =>
    withUserTransaction({ accountId: viewer.accountId, requestIp: viewer.requestIp ?? undefined }, async (tx) => {
      const [row] = await executorOf(tx).execute<{ status: AnswerOutcome }>(sql`select app.answer_nps(${notificationId}::uuid, ${score}::int) as status`);
      return row?.status === "ok" || row?.status === "answered" ? row.status : "not_found";
    }),
};
