import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { ReportStore } from "../application/ports";
import { queueNoticesSql } from "./report-notices-sql";
import { holdsScopeSql, ownStatisticsSql } from "./statistics-sql";

export const privilegedReportStore: ReportStore = {
  // Same read as the screen, for one whole month; aggregates only, so it runs privileged with the role re-checked inside.
  readOwnMonth: (actor, month) =>
    withSystemTransaction({ actorAccountId: actor.accountId, purpose: "statistics: monthly report" }, async (tx) => {
      const sqlTx = executorOf(tx);
      if (!(await holdsScopeSql(sqlTx, actor.accountId, actor.scope))) return "forbidden";
      return (await ownStatisticsSql(sqlTx, { month }, actor.scope)) ?? "forbidden";
    }),

  // No person acts (cron): one transaction, see queueNoticesSql.
  queueNotices: (notice) => withSystemTransaction({ actorAccountId: null, purpose: "statistics: day-1 report notices" }, (tx) => queueNoticesSql(executorOf(tx), notice)),
};
