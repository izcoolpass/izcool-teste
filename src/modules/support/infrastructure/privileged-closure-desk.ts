import "server-only";
import { accountClosureDeps, closureRoleLines } from "@/modules/membership";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { ClosureDesk, DeskActor } from "../application/closure-ports";
import { cancelClosureSql, concludeClosureSql, findClosureSql, listClosuresSql, openClosureCountSql, progressClosureSql, soleAdminOfSql } from "./closure-sql";

/** D163. The use cases checked the super admin (and the password) before any call here; the admin is the audit author. */
const read = <T>(purpose: string, work: (tx: SqlExecutor) => Promise<T>) =>
  withSystemTransaction({ actorAccountId: null, purpose: `closures: ${purpose}` }, (tx) => work(executorOf(tx)));
const write = <T>(actor: DeskActor, purpose: string, work: (tx: SqlExecutor) => Promise<T>) =>
  withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: `closures: ${purpose}` }, (tx) => work(executorOf(tx)));

export const privilegedClosureDesk: ClosureDesk = {
  openCount: () => read("open count", openClosureCountSql),
  list: (page) => read("list", (tx) => listClosuresSql(tx, page)),
  find: (requestId) => read("detail", (tx) => findClosureSql(tx, requestId)),
  rolesOf: async (accountId) => ((await accountClosureDeps().store.account(accountId))?.roles ?? []).map(closureRoleLines),
  soleAdminOf: (accountId) => read("sole admin check", (tx) => soleAdminOfSql(tx, accountId)),
  progress: (target, change, actor) => write(actor, "progress", (tx) => progressClosureSql(tx, target, change)),
  cancel: (target, reason, actor) => write(actor, "cancel", (tx) => cancelClosureSql(tx, target, reason, actor.accountId)),
  conclude: (target, reason, actor) => write(actor, "conclude", (tx) => concludeClosureSql(tx, target, reason, actor.accountId)),
};
