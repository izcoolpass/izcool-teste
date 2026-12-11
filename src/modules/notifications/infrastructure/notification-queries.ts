import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { DEFAULT_TIME_ZONE } from "@/shared/ui/format";
import { internalLink, NOTICE_AUDIENCES, NOTIFICATIONS_PAGE_SIZE, STAFF_ONLY_KINDS, type InboxScope, type NoticeAudience } from "../domain/notification";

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

const STAFF_KINDS = sql.join(STAFF_ONLY_KINDS.map((k) => sql`${k}::app.notification_kind`), sql`, `);

/** The rows of `app.notifications n` the active profile sees (rules on `InboxScope`). */
export function visibleTo(scope: InboxScope): SQL {
  const own = sql`n.account_id = ${scope.accountId}::uuid`;
  if (scope.memberId === null) return scope.delegated ? sql`false` : sql`${own} and n.member_id is null and n.kind <> 'courtesy_granted'`;
  const card = sql`${own} and n.kind not in (${STAFF_KINDS})`;
  // D145 (owner): the adult's own card profile also sees the notices about the cards they hold or look after.
  if (!scope.delegated) return card;
  // The link's start: the dependent's approval or the guardianship's activation (RLS lets this account read its own links).
  return sql`${card} and (n.member_id = ${scope.memberId}::uuid or (n.member_id is null and n.created_at >= coalesce(
    (select coalesce(l.decided_at, l.requested_at) from app.dependent_links l where l.member_id = ${scope.memberId}::uuid and l.status = 'approved'),
    (select max(g.activated_at) from app.guardianships g where g.member_id = ${scope.memberId}::uuid and g.guardian_account_id = ${scope.accountId}::uuid and g.status = 'active'),
    'infinity'::timestamptz)))`;
}

/** One page of the inbox (newest first, 20) with the totals, in the caller's transaction; a fixed number of statements. */
export async function listInboxSql(tx: SqlExecutor, scope: InboxScope, page: number): Promise<Inbox> {
  const [rows, counts] = await Promise.all([
    tx.execute<Row>(sql`
      select n.id, n.kind::text as kind, n.title, n.body, n.deep_link, n.read_at::text as read_at, n.created_at::text as created_at, s.time_zone, s.name as school_name
        from app.notifications n left join app.schools s on s.id = n.school_id
       where ${visibleTo(scope)}
       order by n.created_at desc, n.id desc
       limit ${NOTIFICATIONS_PAGE_SIZE} offset ${(page - 1) * NOTIFICATIONS_PAGE_SIZE}`),
    tx.execute<{ total: number; unread: number; schools: number }>(sql`
      select count(*)::int as total, (count(*) filter (where n.read_at is null))::int as unread, count(distinct n.school_id)::int as schools
        from app.notifications n where ${visibleTo(scope)}`),
  ]);
  const [head] = [...counts];
  const several = Number(head?.schools ?? 0) > 1;
  const items = [...rows].map((r) => ({
    id: r.id, kind: r.kind, title: r.title, body: r.body, link: internalLink(r.deep_link), read: r.read_at !== null, createdAt: r.created_at, timeZone: r.time_zone ?? DEFAULT_TIME_ZONE,
    schoolName: several ? r.school_name : null,
  }));
  return { items, total: Number(head?.total ?? 0), unread: Number(head?.unread ?? 0) };
}

export function listInbox(scope: InboxScope, page: number): Promise<Inbox> {
  return withUserTransaction({ accountId: scope.accountId }, (tx) => listInboxSql(executorOf(tx), scope, page));
}

/**
 * The number on the bell, in the caller's transaction. Without a scope (an older caller) it counts the whole account,
 * staff-only kinds aside.
 */
export async function unreadCountSql(tx: SqlExecutor, accountId: string, scope?: InboxScope): Promise<number> {
  const where = scope ? visibleTo(scope) : sql`n.account_id = ${accountId}::uuid and n.kind <> 'courtesy_granted'`;
  const [row] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.notifications n where ${where} and n.read_at is null`);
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
