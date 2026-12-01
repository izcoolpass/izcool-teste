import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { DeliveryReport, DeviceSubscription, DuePush, PushDeliveryStore } from "../application/push-ports";
import { PUSH_MAX_FAILURES, PUSH_WINDOW_HOURS, type SendTally } from "../domain/push";

type NoticeRow = { id: string; account_id: string; title: string; body: string; deep_link: string | null; send_id: string | null };
type DeviceRow = { id: string; account_id: string; endpoint: string; p256dh: string; auth_secret: string };

const intArray = (values: readonly number[]) => sql`array[${sql.join(values.map((v) => sql`${v}::int`), sql`, `)}]::int[]`;
const uuidList = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/**
 * Cron and `after()` work: no user owns it, so it runs as the table owner. It never takes input from a request:
 * what it sends was written by the database triggers, and every device belongs to the account it was saved under.
 */
export const privilegedPushStore: PushDeliveryStore = {
  claimDue: (limit) =>
    withSystemTransaction({ actorAccountId: null, purpose: "push: claim due notifications" }, async (tx): Promise<DuePush[]> => {
      const db = executorOf(tx);
      // `for update skip locked`: a second runner takes other rows; `sent_at` is stamped right here, in the claim.
      const notices = await db.execute<NoticeRow>(sql`
        with due as (
          select n.id from app.notifications n
           left join app.notification_sends s on s.id = n.send_id
           where n.is_push and n.sent_at is null and n.created_at > now() - make_interval(hours => ${PUSH_WINDOW_HOURS})
             and (s.id is null or s.source = 'system' or not app_private.push_paused(s.source))  -- D155: a paused type is not sent (system never)
           order by n.created_at, n.id
           limit ${limit}
           for update of n skip locked)
        update app.notifications n set sent_at = now() from due where n.id = due.id
        returning n.id, n.account_id, n.title, n.body, n.deep_link, n.send_id`);
      if (notices.length === 0) return [];
      const accounts = [...new Set(notices.map((n) => n.account_id))];
      const devices = await db.execute<DeviceRow>(sql`
        select s.id, s.account_id, s.endpoint, s.p256dh, s.auth_secret from app.push_subscriptions s where s.account_id in (${uuidList(accounts)})`);
      const byAccount = new Map<string, DeviceSubscription[]>();
      for (const d of devices) {
        const list = byAccount.get(d.account_id) ?? [];
        list.push({ id: d.id, endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth_secret });
        byAccount.set(d.account_id, list);
      }
      return notices.map((n) => ({ notificationId: n.id, title: n.title, body: n.body, deepLink: n.deep_link, sendId: n.send_id, devices: byAccount.get(n.account_id) ?? [] }));
    }),

  record: (report: DeliveryReport, tallies: readonly SendTally[]) =>
    withSystemTransaction({ actorAccountId: null, purpose: "push: record delivery results" }, async (tx) => {
      const db = executorOf(tx);
      if (report.succeeded.length > 0) {
        await db.execute(sql`update app.push_subscriptions set last_success_at = now(), failure_count = 0 where id in (${uuidList(report.succeeded)})`);
      }
      if (report.failed.length > 0) {
        await db.execute(sql`update app.push_subscriptions set failure_count = failure_count + 1 where id in (${uuidList(report.failed)})`);
        await db.execute(sql`delete from app.push_subscriptions where id in (${uuidList(report.failed)}) and failure_count >= ${PUSH_MAX_FAILURES}`);
      }
      if (report.gone.length > 0) {
        await db.execute(sql`delete from app.push_subscriptions where id in (${uuidList(report.gone)})`);
      }
      // D155: one UPDATE ... FROM unnest for every send of the run.
      if (tallies.length > 0) {
        await db.execute(sql`select app_private.record_send_delivery(
          array[${sql.join(tallies.map((t) => sql`${t.sendId}::uuid`), sql`, `)}]::uuid[],
          ${intArray(tallies.map((t) => t.targeted))}, ${intArray(tallies.map((t) => t.delivered))},
          ${intArray(tallies.map((t) => t.failed))}, ${intArray(tallies.map((t) => t.removed))})`);
      }
    }),

  queueAutomatic: () =>
    withSystemTransaction({ actorAccountId: null, purpose: "cron: queue automatic offer pushes" }, async (tx) => {
      const [row] = await executorOf(tx).execute<{ n: number }>(sql`select app_private.queue_automatic_offer_pushes() as n`);
      return Number(row?.n ?? 0);
    }),
};
