import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { unreadCountSql } from "./notification-queries";

/** D155 — the number on the staff bell (escola, rede, parceiro): one count in the account's own session. */
export function unreadNotificationCount(accountId: string): Promise<number> {
  return withUserTransaction({ accountId }, (tx) => unreadCountSql(executorOf(tx), accountId));
}
