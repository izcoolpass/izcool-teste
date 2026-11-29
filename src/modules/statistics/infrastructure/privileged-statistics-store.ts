import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { StatisticsStore } from "../application/ports";
import { holdsScopeSql, isSuperAdminSql, ownStatisticsSql, statisticsSql } from "./statistics-sql";

/** Read-only aggregates across every client, so it runs on the privileged connection; super admin is re-checked in the same transaction. */
export const privilegedStatisticsStore: StatisticsStore = {
  read: (actor, period, scope) =>
    withSystemTransaction({ actorAccountId: actor.accountId, purpose: "statistics: admin aggregates" }, async (tx) => {
      const sqlTx = executorOf(tx);
      if (!(await isSuperAdminSql(sqlTx, actor.accountId))) return "forbidden";
      return (await statisticsSql(sqlTx, period, scope)) ?? "not_found";
    }),
  // Own numbers also run privileged (they aggregate rows a session may not read one by one, like other schools'
  // uses at the same store); the scope is the session profile's, and its role is re-checked here.
  readOwn: (actor, period) =>
    withSystemTransaction({ actorAccountId: actor.accountId, purpose: "statistics: own aggregates" }, async (tx) => {
      const sqlTx = executorOf(tx);
      if (!(await holdsScopeSql(sqlTx, actor.accountId, actor.scope))) return "forbidden";
      return (await ownStatisticsSql(sqlTx, period, actor.scope)) ?? "forbidden";
    }),
};
