import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { monthLabel, noticeMonth } from "../domain/report-month";
import { queueNetworkSummariesSql } from "./network-summary-sql";

/** D181, for the cron route: day 1 to 3 (São Paulo) of the month queues last month's summary for the networks; idempotent per month. */
export async function sendNetworkSummaries(now: Date = new Date()): Promise<{ skipped: "not_first_day" } | { month: string; notified: number }> {
  const month = noticeMonth(now);
  if (month === null) return { skipped: "not_first_day" };
  const notified = await withSystemTransaction({ actorAccountId: null, purpose: "cron: network monthly summaries" }, (tx) => queueNetworkSummariesSql(executorOf(tx), { month, label: monthLabel(month) }));
  return { month, notified };
}
