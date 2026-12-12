import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { NotificationStore, SendOutcome, Viewer } from "../application/ports";
import { visibleTo } from "./notification-queries";

const identity = (v: Viewer): SessionIdentity => ({ accountId: v.accountId, requestIp: v.requestIp ?? undefined });

/**
 * Every statement runs as the caller's own session. The session has no INSERT on notifications: the notice
 * is written by `app.send_school_notice`, whose own guard (school_admin of that school), weekly cap and audit
 * run inside the same transaction.
 */
export const notificationStore: NotificationStore = {
  markRead: (viewer, id) =>
    withUserTransaction(identity(viewer), async (tx) => {
      const ids = id !== null ? sql`array[${id}]::uuid[]`
        : viewer.inbox ? sql`array(select n.id from app.notifications n where ${visibleTo(viewer.inbox)} and n.read_at is null)` : sql`null::uuid[]`;
      const [row] = await executorOf(tx).execute<{ n: number }>(sql`select app.mark_notifications_read(${ids}) as n`);
      return Number(row?.n ?? 0);
    }),

  audienceCount: (actor, schoolId, audience) =>
    withUserTransaction(identity(actor), async (tx) => {
      const [row] = await executorOf(tx).execute<{ n: number }>(sql`select app.school_notice_audience(${schoolId}::uuid, ${audience}::text) as n`);
      return Number(row?.n ?? 0);
    }),

  send: (actor, schoolId, notice) =>
    withUserTransaction(identity(actor), async (tx): Promise<SendOutcome> => {
      const [row] = await executorOf(tx).execute<{ status: string; recipients: number; push_queued: number }>(
        sql`select status, recipients, push_queued from app.send_school_notice(${schoolId}::uuid, ${notice.title}::text, ${notice.body}::text, ${notice.audience}::text, ${notice.push}::boolean)`,
      );
      if (row?.status === "ok") return { status: "ok", recipients: Number(row.recipients), pushQueued: Number(row.push_queued) };
      return { status: row?.status === "cap" || row?.status === "push_cap" ? row.status : "empty" };
    }),
};
