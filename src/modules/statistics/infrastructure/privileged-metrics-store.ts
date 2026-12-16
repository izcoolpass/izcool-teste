import "server-only";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { isSuperAdminSql } from "@/shared/infrastructure/db/is-super-admin";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { MetricsStore } from "../application/metrics";
import { metricsOverviewSql, saveVisibilitySql, visibilitySql } from "./metrics/admin-sql";
import { collectMetricsSql } from "./metrics/collect-sql";

const asSuperAdmin = <T>(accountId: string, purpose: string, read: (tx: SqlExecutor) => Promise<T>) =>
  withSystemTransaction({ actorAccountId: accountId, purpose }, async (tx): Promise<T | "forbidden"> => {
    const exec = executorOf(tx);
    return (await isSuperAdminSql(exec, accountId)) ? read(exec) : "forbidden";
  });

export const metricsStore: MetricsStore = {
  overview: (actor) => asSuperAdmin(actor.accountId, "metrics: overview", metricsOverviewSql),
  visibility: (actor) => asSuperAdmin(actor.accountId, "metrics: visibility", visibilitySql),
  saveVisibility: (actor, role, rows) =>
    withSystemTransaction({ actorAccountId: actor.accountId, purpose: "metrics: save visibility" }, (tx) => saveVisibilitySql(executorOf(tx), actor.accountId, role, rows)),
};

/** D174, for the cron route: part of the `maintenance` job, so a failure is recorded and e-mailed like any other. */
export function collectDailyMetrics(): Promise<{ flows: number; stocks: number }> {
  return withSystemTransaction({ actorAccountId: null, purpose: "cron: daily metrics" }, (tx) => collectMetricsSql(executorOf(tx)));
}
