import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { NpsRow } from "../application/ports";
import type { StatisticsScope } from "../domain/statistics";
import { npsSql } from "./nps-sql";
import { windows } from "./sql-window";
import { holdsScopeSql } from "./statistics-sql";

/**
 * The store's own NPS of the last 30 days for its Painel (D152: null under MIN_NPS_ANSWERS answers). Privileged
 * because sessions never read app.nps_responses; the store comes from the verified profile and its owner role is
 * re-checked in the same transaction, exactly as the own-statistics read does.
 */
export function painelNps(accountId: string, scope: StatisticsScope & { kind: "loja" }): Promise<NpsRow | null> {
  return withSystemTransaction({ actorAccountId: accountId, purpose: "statistics: painel nps" }, async (tx) => {
    const exec = executorOf(tx);
    if (!(await holdsScopeSql(exec, accountId, scope))) return null;
    return (await npsSql(exec, windows("30d"), scope))[0] ?? null;
  });
}
