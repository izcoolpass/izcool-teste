import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { InboxScope } from "../domain/notification";
import { unreadCountSql } from "./notification-queries";

/** D145/D155 — the number on the bell of the active profile: one count in the account's own session. */
export function unreadNotificationCount(scope: InboxScope): Promise<number> {
  return withUserTransaction({ accountId: scope.accountId }, (tx) => unreadCountSql(executorOf(tx), scope.accountId, scope));
}
