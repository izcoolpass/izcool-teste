import "server-only";
import { randomInt } from "node:crypto";
import { endSession } from "@/modules/identity";
import { rateLimiter, securityEvents } from "@/modules/security";
import { digest } from "@/shared/infrastructure/crypto/pii";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { deliverNotice } from "@/shared/infrastructure/email/resend-sender";
import { serverEnv } from "@/shared/infrastructure/env";
import type { AccountDeletionDeps, AccountDeletionStore } from "../application/account-deletion";
import { confirmDeletionSql, deletionBlockerSql, saveDeletionCodeSql } from "./account-deletion-sql";
import { pgErrorOf } from "./member-sql";
import { erasedAccounts } from "./privileged-erased-accounts";
import { photoFiles } from "./privileged-photo-files";

const run = <T>(purpose: string, work: (tx: SqlExecutor) => Promise<T>, requestIp?: string | null) =>
  withSystemTransaction({ actorAccountId: null, requestIp: requestIp ?? undefined, purpose: `account deletion: ${purpose}` }, (tx) => work(executorOf(tx)));

export const accountDeletionStore: AccountDeletionStore = {
  blocker: (accountId) => run("blocker", (tx) => deletionBlockerSql(tx, accountId)),
  saveCode: (accountId, codeDigest) => run("save code", (tx) => saveDeletionCodeSql(tx, accountId, codeDigest)),
  async confirm(accountId, codeDigest, requestIp) {
    try {
      return await run("confirm", (tx) => confirmDeletionSql(tx, accountId, codeDigest), requestIp);
    } catch (error) {
      const e = pgErrorOf(error);
      if (e.code === "P0001" && (e.hint === "has_role" || e.hint === "minor")) return e.hint;
      throw error;
    }
  },
};

export function accountDeletionDeps(): AccountDeletionDeps {
  return {
    store: accountDeletionStore,
    newCode: () => String(randomInt(0, 1_000_000)).padStart(6, "0"),
    codeDigest: (code) => digest(code, serverEnv().PII_HMAC_KEY, "account_deletion"),
    // Sent right away, not queued: the code never rests in app.outbox. The idempotency id only needs to be unique per mail.
    sendCode: async (to, code) => (await deliverNotice({ kind: "account_deletion_code", to: to.email, data: { code, name: to.fullName } }, randomInt(1, 2 ** 47))).kind === "sent",
    photoFiles,
    accounts: erasedAccounts,
    endSession,
    limiter: rateLimiter,
    events: securityEvents,
  };
}
