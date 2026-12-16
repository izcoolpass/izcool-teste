import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { HealthRow, HealthStatistics } from "../application/ports";
import { healthScore } from "../domain/health";
import type { StatisticsScope } from "../domain/statistics";
import { n, scoped } from "./sql-window";

/** The ranking shows this many schools, lowest score first. */
const RANKING_SIZE = 10;

/**
 * D151: the health facts of every school in scope, over the last 30 days, in ONE statement (cards, uses and
 * partnerships are aggregated per school, never queried per school). The score itself is the pure `healthScore`.
 */
export async function healthRowsSql(tx: SqlExecutor, scope: StatisticsScope | null): Promise<HealthRow[]> {
  const since = sql`(now() - interval '30 days')`;
  const used = sql`r.status = 'approved' and r.created_at >= ${since} and r.school_id in (select id from in_scope)`;
  const rows = await tx.execute(sql`
    with in_scope as (
      select s.id, s.name from app.schools s where s.status in ('trial', 'active') and ${scoped(scope, sql`s.id`, sql`null`)}
    ), members_used as (
      select distinct r.member_id from app.redemptions r where ${used} and r.member_id is not null
    ), cards as (
      select m.school_id, count(*)::int as active, (count(*) filter (where m.account_id is not null))::int as activated,
             (count(*) filter (where a.last_seen_at >= ${since} or mu.member_id is not null))::int as engaged
        from app.members m
        join in_scope s on s.id = m.school_id
        left join app.accounts a on a.id = m.account_id
        left join members_used mu on mu.member_id = m.id
       where m.status = 'active' group by m.school_id
    ), uses as (
      select r.school_id, count(*)::int as uses from app.redemptions r where ${used} group by r.school_id
    ), pairs as (
      select distinct r.school_id, r.partner_id from app.redemptions r where ${used}
    ), partners as (
      select ps.school_id, count(*)::int as active, count(pr.partner_id)::int as with_use
        from app.partnerships ps
        join in_scope s on s.id = ps.school_id
        left join pairs pr on pr.school_id = ps.school_id and pr.partner_id = ps.partner_id
       where ps.status = 'active' group by ps.school_id
    )
    select s.id, s.name, coalesce(c.active, 0) as active_cards, coalesce(c.activated, 0) as activated_cards, coalesce(c.engaged, 0) as engaged_cards,
           coalesce(p.active, 0) as active_partnerships, coalesce(p.with_use, 0) as partnerships_with_use, coalesce(u.uses, 0) as approved_uses
      from in_scope s
      left join cards c on c.school_id = s.id
      left join uses u on u.school_id = s.id
      left join partners p on p.school_id = s.id`);
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    health: healthScore({
      activeCards: n(r.active_cards), activatedCards: n(r.activated_cards), engagedCards: n(r.engaged_cards),
      activePartnerships: n(r.active_partnerships), partnershipsWithUse: n(r.partnerships_with_use), approvedUses: n(r.approved_uses),
    }),
  }));
}

/** The ranking of the Estatísticas page. A store has no health score: null. */
export async function healthSql(tx: SqlExecutor, scope: StatisticsScope | null): Promise<HealthStatistics | null> {
  if (scope?.kind === "loja") return null;
  const all = await healthRowsSql(tx, scope);
  const scored = all.filter((r) => r.health !== null).sort((a, b) => (a.health?.total ?? 0) - (b.health?.total ?? 0) || a.name.localeCompare(b.name, "pt-BR"));
  return {
    ranking: scored.slice(0, RANKING_SIZE),
    withoutData: all.length - scored.length,
    school: scope?.kind === "escola" ? (all[0] ?? null) : null,
  };
}
