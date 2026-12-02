import "server-only";
import { sql } from "drizzle-orm";
import { decimalStringToCents } from "@/shared/domain/money";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { HistoryStore } from "../application/ports";
import type { MemberHistory, MemberUse, StoreFilters, StoreHistory, StoreUse, UseMemberKind, UseStatus } from "../domain/types";

/**
 * Both histories are read as the caller's own session (RLS is the second lock), and each query still
 * names the card or the store itself: household RLS would also hand a member their dependents' rows.
 * Rows are looked up by `id` and never by a timestamp read back into JS (redemptions is partitioned).
 * The queries take an executor so the integration tests can run them under RLS in a rolled-back transaction.
 */

type MemberRow = { id: string; created_at: Date | string; status: UseStatus; saved_amount: string; courtesy: boolean; time_zone: string; trade_name: string | null; title: string | null };
type Totals = { uses: number; saved: string; listed: number };

const toMemberUse = (r: MemberRow): MemberUse => ({
  id: r.id, at: new Date(r.created_at), timeZone: r.time_zone, storeName: r.trade_name, benefitTitle: r.title,
  savedCents: decimalStringToCents(r.saved_amount), status: r.status, courtesy: r.courtesy,
});

export async function memberUsesSql(tx: SqlExecutor, card: { memberId: string; schoolId: string }, limit: number, offset: number): Promise<MemberHistory> {
  // One aggregate for the headline number and the count: never a sum over the visible page.
  const [totals] = await tx.execute<Totals & Record<string, unknown>>(sql`
    select (count(*) filter (where status = 'approved'))::int as uses,
           coalesce(sum(saved_amount) filter (where status = 'approved'), 0)::text as saved,
           count(*)::int as listed
      from app.redemptions
     where member_id = ${card.memberId} and school_id = ${card.schoolId} and status in ('approved', 'cancelled')`);
  // The store and the benefício are left joins: a member's session no longer reads them once the
  // partnership ended or the benefício was paused, and the use must still be listed (D105).
  const rows = await tx.execute<MemberRow & Record<string, unknown>>(sql`
    select r.id, r.created_at, r.status::text as status, r.saved_amount::text as saved_amount, r.courtesy, s.time_zone, p.trade_name, b.title
      from app.redemptions r
      join app.schools s on s.id = r.school_id
      left join app.partners p on p.id = r.partner_id
      left join app.benefits b on b.id = r.benefit_id and b.school_id = r.school_id and b.partner_id = r.partner_id
     where r.member_id = ${card.memberId} and r.school_id = ${card.schoolId} and r.status in ('approved', 'cancelled')
     order by r.created_at desc, r.id desc
     limit ${limit} offset ${offset}`);
  return { totalSavedCents: decimalStringToCents(totals?.saved ?? "0"), usesCount: totals?.uses ?? 0, listed: totals?.listed ?? 0, rows: rows.map(toMemberUse) };
}

type StoreRow = {
  id: string; created_at: Date | string; status: UseStatus; school_name: string; time_zone: string; member_code: string | null; member_kind: UseMemberKind | null;
  title: string | null; attendant: string; purchase_amount: string | null; discount_amount: string; saved_amount: string; courtesy: boolean; cancel_reason: string | null; cancellable: boolean; offline_validated: boolean; deny_reason: string | null;
};

const toStoreUse = (r: StoreRow): StoreUse => ({
  id: r.id, at: new Date(r.created_at), timeZone: r.time_zone, schoolName: r.school_name, memberCode: r.member_code, memberKind: r.member_kind,
  benefitTitle: r.title, attendant: r.attendant, purchaseCents: r.purchase_amount === null ? null : decimalStringToCents(r.purchase_amount),
  discountCents: decimalStringToCents(r.discount_amount), savedCents: decimalStringToCents(r.saved_amount), status: r.status, courtesy: r.courtesy, cancelReason: r.cancel_reason,
  cancellable: r.cancellable, offline: r.offline_validated, denyReason: r.deny_reason,
});

/** The calendar days the owner typed are days in `timeZone`; Postgres turns them into instants, so the server's zone never matters. */
const inPeriod = (f: StoreFilters) =>
  sql`r.created_at >= (${f.from}::date)::timestamp at time zone ${f.timeZone} and r.created_at < ((${f.to}::date + 1))::timestamp at time zone ${f.timeZone}`;

export async function storeUsesSql(tx: SqlExecutor, partnerId: string, filters: StoreFilters, limit: number, offset: number): Promise<StoreHistory> {
  const status = filters.status ?? "";
  // The summary covers the whole range whatever the status filter says; `listed` is what pagination counts.
  const [totals] = await tx.execute<Totals & Record<string, unknown>>(sql`
    select (count(*) filter (where r.status = 'approved'))::int as uses,
           coalesce(sum(r.saved_amount) filter (where r.status = 'approved'), 0)::text as saved,
           (count(*) filter (where ${status}::text = '' or r.status::text = ${status}))::int as listed
      from app.redemptions r
     where r.partner_id = ${partnerId} and r.status in ('approved', 'cancelled', 'offline_invalidated') and ${inPeriod(filters)}`);
  const rows = await tx.execute<StoreRow & Record<string, unknown>>(sql`
    select r.id, r.created_at, r.status::text as status, sc.name as school_name, sc.time_zone, r.member_code, r.member_kind::text as member_kind,
           b.title, st.display_name::text as attendant, r.purchase_amount::text as purchase_amount, r.discount_amount::text as discount_amount,
           r.saved_amount::text as saved_amount, r.courtesy, r.cancel_reason, r.offline_validated, r.deny_reason::text as deny_reason,
           (r.status = 'approved' and r.created_at > now() - interval '24 hours') as cancellable
      from app.redemptions r
      join app.schools sc on sc.id = r.school_id
      join app.partner_staff st on st.id = r.staff_id and st.partner_id = r.partner_id
      left join app.benefits b on b.id = r.benefit_id and b.partner_id = r.partner_id
     where r.partner_id = ${partnerId} and r.status in ('approved', 'cancelled', 'offline_invalidated') and ${inPeriod(filters)}
       and (${status}::text = '' or r.status::text = ${status})
     order by r.created_at desc, r.id desc
     limit ${limit} offset ${offset}`);
  return { usesCount: totals?.uses ?? 0, totalSavedCents: decimalStringToCents(totals?.saved ?? "0"), listed: totals?.listed ?? 0, rows: rows.map(toStoreUse) };
}

export const historyStore: HistoryStore = {
  memberUses: (viewer, card, limit, offset) => withUserTransaction(viewer, (tx) => memberUsesSql(executorOf(tx), card, limit, offset)),
  storeUses: (viewer, partnerId, filters, limit, offset) => withUserTransaction(viewer, (tx) => storeUsesSql(executorOf(tx), partnerId, filters, limit, offset)),
};
