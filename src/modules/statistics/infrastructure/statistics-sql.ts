import { sql, type SQL } from "drizzle-orm";
import { NETWORK_PERIODS, REPORT_TIME_ZONE, type NetworkPeriod } from "@/modules/tenancy";
import { decimalStringToCents } from "@/shared/domain/money";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
export { isSuperAdminSql } from "@/shared/infrastructure/db/is-super-admin";
import type { DependentsStatistics, OwnStatisticsData, Pair, RankRow, StatisticsData } from "../application/ports";
import type { StatisticsScope } from "../domain/statistics";

/** Aggregate reads of D141. Each function runs inside the caller's transaction; nothing is summed in JS. */

/**
 * Current window [cs, now) and the previous one [ps, pe) of the same length. Days: N days back (as the network
 * panel). "Este mês": since the 1st in São Paulo; the previous window is the previous month up to the same elapsed time.
 */
function windows(period: NetworkPeriod): { cs: SQL; ps: SQL; pe: SQL } {
  const days = NETWORK_PERIODS[period].days;
  if (days === null) {
    const cs = sql`(date_trunc('month', now() at time zone ${REPORT_TIME_ZONE}) at time zone ${REPORT_TIME_ZONE})`;
    const ps = sql`((date_trunc('month', now() at time zone ${REPORT_TIME_ZONE}) - interval '1 month') at time zone ${REPORT_TIME_ZONE})`;
    return { cs, ps, pe: sql`least(${ps} + (now() - ${cs}), ${cs})` };
  }
  return { cs: sql`(now() - make_interval(days => ${days}))`, ps: sql`(now() - make_interval(days => ${days * 2}))`, pe: sql`(now() - make_interval(days => ${days}))` };
}

/** Filter on rows that carry school_id and/or partner_id. */
function scoped(scope: StatisticsScope | null, school: SQL, partner: SQL): SQL {
  if (!scope) return sql`true`;
  if (scope.kind === "escola") return sql`${school} = ${scope.id}::uuid`;
  if (scope.kind === "loja") return sql`${partner} = ${scope.id}::uuid`;
  return sql`${school} in (select id from app.schools where network_id = ${scope.id}::uuid)`;
}

async function scopeNameSql(tx: SqlExecutor, scope: StatisticsScope): Promise<string | null> {
  const query = {
    escola: sql`select name from app.schools where id = ${scope.id}::uuid`,
    loja: sql`select trade_name as name from app.partners where id = ${scope.id}::uuid`,
    rede: sql`select name from app.networks where id = ${scope.id}::uuid`,
  }[scope.kind];
  return (await tx.execute<{ name: string }>(query))[0]?.name ?? null;
}

const n = (v: unknown) => Number(v ?? 0);
const pair = (current: unknown, previous: unknown): Pair => ({ current: n(current), previous: n(previous) });

async function clientsSql(tx: SqlExecutor): Promise<NonNullable<StatisticsData["clients"]>> {
  const [r] = await tx.execute(sql`
    select (select count(*) from app.schools where status in ('trial', 'active'))::int as schools,
           (select count(*) from app.partners where status = 'active')::int as stores,
           (select count(*) from app.networks where status = 'active')::int as networks`);
  return { schools: n(r?.schools), stores: n(r?.stores), networks: n(r?.networks) };
}

async function cardsSql(tx: SqlExecutor, scope: StatisticsScope | null): Promise<StatisticsData["cards"]> {
  // A store's cards are those of the schools it has an active partnership with.
  const where =
    scope?.kind === "loja"
      ? sql`m.school_id in (select school_id from app.partnerships where partner_id = ${scope.id}::uuid and status = 'active')`
      : scoped(scope, sql`m.school_id`, sql`null`);
  const [r] = await tx.execute(sql`
    select count(*)::int as active,
           (count(*) filter (where m.account_id is not null))::int as activated,
           (count(*) filter (where exists (select 1 from app.member_photos ph where ph.member_id = m.id and ph.is_current and ph.status = 'approved')))::int as with_photo
      from app.members m where m.status = 'active' and ${where}`);
  return { active: n(r?.active), activated: n(r?.activated), withPhoto: n(r?.with_photo) };
}

async function usageSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData["usage"]> {
  const { cs, ps, pe } = windows(period);
  const cur = sql`r.created_at >= ${cs}`;
  const prev = sql`r.created_at >= ${ps} and r.created_at < ${pe}`;
  const [r] = await tx.execute(sql`
    select (count(*) filter (where ${cur}))::int as uses_cur, (count(*) filter (where ${prev}))::int as uses_prev,
           coalesce(sum(r.saved_amount) filter (where ${cur}), 0)::text as saved_cur, coalesce(sum(r.saved_amount) filter (where ${prev}), 0)::text as saved_prev,
           (count(*) filter (where r.courtesy and ${cur}))::int as courtesy_cur, (count(*) filter (where r.courtesy and ${prev}))::int as courtesy_prev
      from app.redemptions r
     where r.status = 'approved' and r.created_at >= ${ps} and ${scoped(scope, sql`r.school_id`, sql`r.partner_id`)}`);
  return {
    uses: pair(r?.uses_cur, r?.uses_prev),
    savedCents: { current: decimalStringToCents(String(r?.saved_cur ?? "0")), previous: decimalStringToCents(String(r?.saved_prev ?? "0")) },
    courtesies: pair(r?.courtesy_cur, r?.courtesy_prev),
  };
}

async function rankingSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData["ranking"]> {
  const where = sql`r.status = 'approved' and r.created_at >= ${windows(period).cs} and ${scoped(scope, sql`r.school_id`, sql`r.partner_id`)}`;
  const top = (query: SQL) => tx.execute<{ id: string; name: string; detail: string | null; uses: number }>(query);
  const [schools, stores, offers] = await Promise.all([
    top(sql`select s.id, s.name, null::text as detail, count(*)::int as uses from app.redemptions r join app.schools s on s.id = r.school_id
             where ${where} group by s.id, s.name order by uses desc, s.name limit 5`),
    top(sql`select p.id, p.trade_name as name, null::text as detail, count(*)::int as uses from app.redemptions r join app.partners p on p.id = r.partner_id
             where ${where} group by p.id, p.trade_name order by uses desc, p.trade_name limit 5`),
    top(sql`select b.id, b.title as name, p.trade_name as detail, count(*)::int as uses from app.redemptions r
             join app.benefits b on b.id = r.benefit_id join app.partners p on p.id = r.partner_id
             where ${where} group by b.id, b.title, p.trade_name order by uses desc, b.title limit 5`),
  ]);
  const rows = (list: typeof schools): RankRow[] => list.map((r) => ({ id: r.id, name: r.name, detail: r.detail, uses: n(r.uses) }));
  return { schools: rows(schools), stores: rows(stores), offers: rows(offers) };
}

async function partnershipsSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData["partnerships"]> {
  const { cs } = windows(period);
  const [r] = await tx.execute(sql`
    select (count(*) filter (where ps.started_at >= ${cs}))::int as started, (count(*) filter (where ps.ended_at >= ${cs}))::int as ended,
           (count(*) filter (where ps.status = 'paused'))::int as paused
      from app.partnerships ps where ${scoped(scope, sql`ps.school_id`, sql`ps.partner_id`)}`);
  const [b] = await tx.execute(sql`
    select count(*)::int as pending from app.benefits b where b.approval_status = 'pending' and b.status <> 'archived' and ${scoped(scope, sql`b.school_id`, sql`b.partner_id`)}`);
  return { started: n(r?.started), ended: n(r?.ended), paused: n(r?.paused), pendingOffers: n(b?.pending) };
}

/** D142: pauses read from app.partnership_status_history (written by triggers on every status change). */
async function pausesSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData["pauses"]> {
  const { cs } = windows(period);
  const ps = scoped(scope, sql`ps.school_id`, sql`ps.partner_id`);
  const [closed, coverage, admin, now] = await Promise.all([
    // A pause closes when the next change leaves 'paused'; its length is the gap to the row that opened it.
    tx.execute(sql`
      with t as (
        select h.status, h.previous, h.changed_at,
               lag(h.status) over w as prev_status, lag(h.changed_at) over w as prev_at
          from app.partnership_status_history h
         where h.partnership_id is not null and ${scoped(scope, sql`h.school_id`, sql`h.partner_id`)}
        window w as (partition by h.partnership_id order by h.changed_at))
      select (count(*) filter (where previous = 'paused' and status = 'active'))::int as resumed,
             extract(epoch from avg(changed_at - prev_at) filter (where prev_status = 'paused' and status <> 'paused'))::float8 as avg_seconds
        from t where changed_at >= ${cs}`),
    tx.execute(sql`
      select (count(*) filter (where paused > 0 and active = 0))::int as everywhere, (count(*) filter (where paused > 0 and active > 0))::int as somewhere
        from (select ps.partner_id, count(*) filter (where ps.status = 'paused') as paused, count(*) filter (where ps.status = 'active') as active
                from app.partnerships ps
               -- The stores in scope, counted over ALL their partnerships: paused at this school but active at another is "some".
               where ps.partner_id in (select ps.partner_id from app.partnerships ps where ${ps}) group by ps.partner_id) x`),
    tx.execute(sql`
      select count(*)::int as paused from app.partners p
       where p.status = 'paused' and ${scope ? sql`exists (select 1 from app.partnerships ps where ps.partner_id = p.id and ${ps})` : sql`true`}`),
    tx.execute<{ id: string; store: string; school: string; since: string }>(sql`
      select ps.id, p.trade_name as store, s.name as school,
             to_char(coalesce((select max(h.changed_at) from app.partnership_status_history h where h.partnership_id = ps.id and h.status = 'paused'), ps.updated_at)
                     at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as since
        from app.partnerships ps join app.partners p on p.id = ps.partner_id join app.schools s on s.id = ps.school_id
       where ps.status = 'paused' and ${ps}
       order by since, p.trade_name limit 10`),
  ]);
  const avg = closed[0]?.avg_seconds;
  return {
    resumed: n(closed[0]?.resumed),
    avgPauseSeconds: avg === null || avg === undefined ? null : Number(avg),
    pausedEverywhere: n(coverage[0]?.everywhere),
    pausedSomewhere: n(coverage[0]?.somewhere),
    storesPausedByAdmin: n(admin[0]?.paused),
    pausedNow: now.map((r) => ({ id: r.id, store: r.store, school: r.school, since: r.since })),
  };
}

/** Null when the chosen client does not exist. */
export async function statisticsSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData | null> {
  const scopeName = scope ? await scopeNameSql(tx, scope) : null;
  if (scope && scopeName === null) return null;
  const [clients, cards, usage, ranking, partnerships, pauses] = await Promise.all([
    scope ? Promise.resolve(null) : clientsSql(tx),
    cardsSql(tx, scope),
    usageSql(tx, period, scope),
    rankingSql(tx, period, scope),
    partnershipsSql(tx, period, scope),
    pausesSql(tx, period, scope),
  ]);
  return { scopeName, clients, cards, usage, ranking, partnerships, pauses };
}

/** The role behind an own-statistics read is still active (a school role for a school, the owner for a store). */
export async function holdsScopeSql(tx: SqlExecutor, accountId: string, scope: StatisticsScope): Promise<boolean> {
  const role = scope.kind === "escola"
    ? sql`ra.school_id = ${scope.id}::uuid and ra.role in ('school_admin', 'school_staff')`
    : scope.kind === "loja" ? sql`ra.partner_id = ${scope.id}::uuid and ra.role = 'partner_owner'` : sql`false`;
  const [r] = await tx.execute<{ ok: boolean }>(sql`
    select exists (select 1 from app.role_assignments ra where ra.account_id = ${accountId}::uuid and ra.status = 'active' and ${role}) as ok`);
  return r?.ok === true;
}

/** Store only: approved uses per ISO weekday and per 3-hour band in the period, São Paulo time, counted in SQL. */
async function rhythmSql(tx: SqlExecutor, period: NetworkPeriod, partnerId: string): Promise<NonNullable<OwnStatisticsData["rhythm"]>> {
  const where = sql`r.status = 'approved' and r.created_at >= ${windows(period).cs} and r.partner_id = ${partnerId}::uuid`;
  const local = sql`(r.created_at at time zone ${REPORT_TIME_ZONE})`;
  const [days, bands] = await Promise.all([
    tx.execute<{ k: number; uses: number }>(sql`select extract(isodow from ${local})::int as k, count(*)::int as uses from app.redemptions r where ${where} group by 1`),
    tx.execute<{ k: number; uses: number }>(sql`select (extract(hour from ${local})::int / 3) as k, count(*)::int as uses from app.redemptions r where ${where} group by 1`),
  ]);
  const byWeekday = Array.from({ length: 7 }, () => 0);
  const byBand = Array.from({ length: 8 }, () => 0);
  for (const d of days) byWeekday[n(d.k) - 1] = n(d.uses);
  for (const b of bands) byBand[n(b.k)] = n(b.uses);
  return { byWeekday, byBand };
}

async function staffRankingSql(tx: SqlExecutor, period: NetworkPeriod, partnerId: string): Promise<RankRow[]> {
  const rows = await tx.execute<{ id: string; name: string; uses: number }>(sql`
    select st.id, st.display_name::text as name, count(*)::int as uses
      from app.redemptions r join app.partner_staff st on st.id = r.staff_id
     where r.status = 'approved' and r.created_at >= ${windows(period).cs} and r.partner_id = ${partnerId}::uuid
     group by st.id, st.display_name order by uses desc, name limit 5`);
  return rows.map((r) => ({ id: r.id, name: r.name, detail: null, uses: n(r.uses) }));
}

/** D144, school only: dependents now (links and slot types) and the uses of the period by dependents against holders, all in two aggregates. */
async function dependentsSql(tx: SqlExecutor, period: NetworkPeriod, schoolId: string): Promise<DependentsStatistics> {
  const [counts, usage] = await Promise.all([
    tx.execute(sql`
      select coalesce((select dependents_enabled from app.school_settings where school_id = ${schoolId}::uuid), false) as enabled,
             (count(*) filter (where l.status = 'approved' and d.status = 'active'))::int as active,
             (count(*) filter (where l.status = 'pending'))::int as pending,
             (count(*) filter (where l.status = 'approved' and d.status = 'active' and sl.slot_type = 'free'))::int as free,
             (count(*) filter (where l.status = 'approved' and d.status = 'active' and sl.slot_type = 'paid'))::int as paid
        from app.dependent_links l
        join app.members d on d.id = l.member_id and d.school_id = l.school_id
        join app.dependent_slots sl on sl.id = l.slot_id
       where l.school_id = ${schoolId}::uuid`),
    tx.execute(sql`
      select (count(*) filter (where m.kind = 'dependent'))::int as dep_uses, coalesce(sum(r.saved_amount) filter (where m.kind = 'dependent'), 0)::text as dep_saved,
             (count(*) filter (where m.kind <> 'dependent'))::int as holder_uses, coalesce(sum(r.saved_amount) filter (where m.kind <> 'dependent'), 0)::text as holder_saved
        from app.redemptions r join app.members m on m.id = r.member_id
       where r.status = 'approved' and r.school_id = ${schoolId}::uuid and r.created_at >= ${windows(period).cs}`),
  ]);
  const [c, u] = [counts[0], usage[0]];
  return {
    enabled: c?.enabled === true, active: n(c?.active), pending: n(c?.pending), free: n(c?.free), paid: n(c?.paid),
    usage: {
      dependents: { uses: n(u?.dep_uses), savedCents: decimalStringToCents(String(u?.dep_saved ?? "0")) },
      holders: { uses: n(u?.holder_uses), savedCents: decimalStringToCents(String(u?.holder_saved ?? "0")) },
    },
  };
}

/** A school's or a store's own numbers (null when the client does not exist). A store never gets card counts. */
export async function ownStatisticsSql(tx: SqlExecutor, period: NetworkPeriod, scope: StatisticsScope): Promise<OwnStatisticsData | null> {
  const scopeName = await scopeNameSql(tx, scope);
  if (scopeName === null) return null;
  if (scope.kind === "loja") {
    const [usage, ranking, rhythm, staff] = await Promise.all([
      usageSql(tx, period, scope), rankingSql(tx, period, scope), rhythmSql(tx, period, scope.id), staffRankingSql(tx, period, scope.id),
    ]);
    return { scopeName, usage, cards: null, ranking: { schools: ranking.schools, stores: [], offers: ranking.offers, staff }, rhythm, dependents: null };
  }
  const [cards, usage, ranking, dependents] = await Promise.all([
    cardsSql(tx, scope), usageSql(tx, period, scope), rankingSql(tx, period, scope), dependentsSql(tx, period, scope.id),
  ]);
  return { scopeName, usage, cards, ranking: { schools: [], stores: ranking.stores, offers: ranking.offers, staff: [] }, rhythm: null, dependents };
}
