import "server-only";
import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { DEFAULT_TIME_ZONE } from "@/shared/ui/format";
import { internalLink, NOTICE_AUDIENCES, NOTIFICATIONS_PAGE_SIZE, type NoticeAudience } from "../domain/notification";

/** Read side, as the account's own session: RLS keeps the inbox to its own rows (the explicit account filter is the ownership check on top). */

export interface InboxItem {
  id: string;
  /** `app.notification_kind`, e.g. "nps_request" (D152) gets an inline answer. */
  kind: string;
  title: string;
  body: string;
  /** Internal path or null. */
  link: string | null;
  read: boolean;
  createdAt: string;
  /** The school's time zone, for the date shown. */
  timeZone: string;
  /** The sending school's name, shown only when the inbox has notices from more than one school. */
  schoolName: string | null;
}

export interface Inbox {
  items: InboxItem[];
  total: number;
  unread: number;
}

type Row = { id: string; kind: string; title: string; body: string; deep_link: string | null; read_at: string | null; created_at: string; time_zone: string | null; school_name: string | null };

/** One page of the inbox (newest first, 20) with the totals; a fixed number of statements. */
export async function listInbox(accountId: string, page: number): Promise<Inbox> {
  return withUserTransaction({ accountId }, async (tx) => {
    const [rows, counts] = await Promise.all([
      tx.execute<Row>(sql`
        select n.id, n.kind::text as kind, n.title, n.body, n.deep_link, n.read_at::text as read_at, n.created_at::text as created_at, s.time_zone, s.name as school_name
          from app.notifications n left join app.schools s on s.id = n.school_id
         where n.account_id = ${accountId}::uuid and n.kind <> 'courtesy_granted'
         order by n.created_at desc, n.id desc
         limit ${NOTIFICATIONS_PAGE_SIZE} offset ${(page - 1) * NOTIFICATIONS_PAGE_SIZE}`),
      tx.execute<{ total: number; unread: number; schools: number }>(sql`
        select count(*)::int as total, (count(*) filter (where read_at is null))::int as unread, count(distinct school_id)::int as schools
          from app.notifications where account_id = ${accountId}::uuid and kind <> 'courtesy_granted'`),
    ]);
    const [head] = [...counts];
    const several = Number(head?.schools ?? 0) > 1;
    const items = [...rows].map((r) => ({
      id: r.id, kind: r.kind, title: r.title, body: r.body, link: internalLink(r.deep_link), read: r.read_at !== null, createdAt: r.created_at, timeZone: r.time_zone ?? DEFAULT_TIME_ZONE,
      schoolName: several ? r.school_name : null,
    }));
    return { items, total: Number(head?.total ?? 0), unread: Number(head?.unread ?? 0) };
  });
}

/** The number on the bell: one count over the partial index of unread rows (staff-only kinds are not the member's). Runs in the caller's transaction. */
export async function unreadCountSql(tx: SqlExecutor, accountId: string): Promise<number> {
  const [row] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.notifications where account_id = ${accountId}::uuid and read_at is null and kind <> 'courtesy_granted'`);
  return Number(row?.n ?? 0);
}

export interface SentNotice {
  id: string;
  title: string;
  audience: NoticeAudience;
  recipients: number;
  createdAt: string;
  timeZone: string;
  /** D155: sent with a push to the devices (1 per school per week). */
  withPush: boolean;
}

type SentRow = { id: string; title: string; audience: string; recipient_count: number; created_at: string; time_zone: string; last_week: boolean; with_push: boolean };

/** What this school sent, newest first (RLS: the schools the caller manages), and how many fall in the weekly cap. */
export async function listSentSchoolNotices(accountId: string, schoolId: string): Promise<{ notices: SentNotice[]; lastWeek: number; pushLastWeek: boolean }> {
  return withUserTransaction({ accountId }, async (tx) => {
    const rows = [...(await tx.execute<SentRow>(sql`
      select n.id, n.title, n.audience, n.recipient_count, n.created_at::text as created_at, s.time_zone, (n.created_at > now() - interval '7 days') as last_week, n.with_push
        from app.school_notices n join app.schools s on s.id = n.school_id
       where n.school_id = ${schoolId}::uuid
       order by n.created_at desc limit 50`))];
    return {
      lastWeek: rows.filter((r) => r.last_week).length,
      pushLastWeek: rows.some((r) => r.last_week && r.with_push),
      notices: rows.map((r) => ({
        id: r.id, title: r.title, audience: (NOTICE_AUDIENCES as readonly string[]).includes(r.audience) ? (r.audience as NoticeAudience) : "all",
        recipients: Number(r.recipient_count), createdAt: r.created_at, timeZone: r.time_zone, withPush: r.with_push === true,
      })),
    };
  });
}
