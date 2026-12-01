import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { NetworkPeriod } from "@/modules/tenancy";
import type { PushData } from "../domain/push";
import type { StatisticsScope } from "../domain/statistics";
import { platformPushSql, schoolPushSql, storePushSql } from "./push-sql";
import { windows } from "./sql-window";

/**
 * notification_sends and push_subscriptions have no session access, so the push numbers are read here as the table
 * owner. Each read is guarded in SQL by the caller's account (super admin, a managed school, an owned store), so a
 * page that forgets `requireActor` still reads nothing: the numbers come back as zeros.
 */

/** The super admin's block; `scope` is the client chosen on the page. */
export function adminPushStatistics(accountId: string, period: NetworkPeriod, scope: StatisticsScope | null): Promise<PushData> {
  return withSystemTransaction({ actorAccountId: accountId, purpose: "statistics: platform push" }, (tx) => platformPushSql(executorOf(tx), windows(period), scope));
}

/** A school's or a store's own block; the scope is the verified session profile's. A network scope has none. */
export async function ownPushStatistics(accountId: string, period: NetworkPeriod, scope: StatisticsScope): Promise<PushData | null> {
  if (scope.kind === "rede") return null;
  return withSystemTransaction({ actorAccountId: accountId, purpose: "statistics: own push" }, (tx) => {
    const w = windows(period);
    return scope.kind === "escola" ? schoolPushSql(executorOf(tx), w, scope.id) : storePushSql(executorOf(tx), w, scope.id);
  });
}
