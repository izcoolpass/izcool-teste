import "server-only";
import { after } from "next/server";
import { deliverNoticeRow, rateLimiter, securityEvents } from "@/modules/security";
import { brand } from "@/shared/config/brand";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import { runOutbox } from "@/shared/infrastructure/privileged-outbox-worker";
import type { AccountClosureDeps, AccountClosureStore } from "../application/account-closure";
import { closureAccountSql, lastClosureRequestSql, openClosureRequestSql, submitClosureSql, withdrawClosureSql } from "./account-closure-sql";

const read = <T>(purpose: string, work: (tx: SqlExecutor) => Promise<T>) =>
  withSystemTransaction({ actorAccountId: null, purpose: `account closure: ${purpose}` }, (tx) => work(executorOf(tx)));

export const accountClosureStore: AccountClosureStore = {
  account: (accountId) => read("account and roles", (tx) => closureAccountSql(tx, accountId)),
  lastRequestAt: (accountId) => read("last request", (tx) => lastClosureRequestSql(tx, accountId)),
  openRequestAt: (accountId) => read("open request", (tx) => openClosureRequestSql(tx, accountId)),
  withdraw: (actor) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "account closure: withdraw" }, (tx) =>
      withdrawClosureSql(executorOf(tx), actor.accountId),
    ),
  // The actor is the account itself, so the audit row names it and keeps the request IP (write_audit reads app.request_ip).
  submit: (actor, compose) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "account closure: request" }, (tx) =>
      submitClosureSql(executorOf(tx), actor.accountId, compose),
    ),
};

export function accountClosureDeps(): AccountClosureDeps {
  return {
    store: accountClosureStore,
    recipients: () => [...new Set([brand.supportEmail, ...(serverEnv().ALERT_EMAIL_TO ?? [])])].slice(0, 10),
    limiter: rateLimiter,
    events: securityEvents,
    deliverSoon: () => {
      try {
        after(() => runOutbox({ "email.notice": deliverNoticeRow }, { limit: 5, topics: ["email.notice"], newestFirst: true }).catch((error: unknown) => log.error("closure mail kick failed", {}, error)));
      } catch {
        // Outside a request scope the next scheduled run delivers it.
      }
    },
    now: () => new Date(),
  };
}
