import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { isSuperAdminSql } from "@/shared/infrastructure/db/is-super-admin";
import type { MetricRole } from "@/shared/domain/metrics";
import type { MetricsOverview } from "../../application/metrics";
import { choiceId, type VisibilityRow } from "../../domain/metric-visibility";

export async function metricsOverviewSql(tx: SqlExecutor): Promise<MetricsOverview> {
  const [[last], rows] = await Promise.all([
    tx.execute<{ day: string | null }>(sql`select max(day)::text as day from app.metric_days`),
    tx.execute<{ metric: string; since: string; week: string; week_with_today: string; latest: string | null }>(sql`
      select metric, min(day)::text as since,
             coalesce(sum(value) filter (where day between (now() at time zone 'America/Sao_Paulo')::date - 7 and (now() at time zone 'America/Sao_Paulo')::date - 1), 0)::text as week,
             coalesce(sum(value) filter (where day >= (now() at time zone 'America/Sao_Paulo')::date - 6), 0)::text as week_with_today,
             sum(value) filter (where day = (select max(day) from app.metric_days))::text as latest
        from app.metric_daily where dimension = '' group by metric`),
  ]);
  return { lastDay: last?.day ?? null, totals: Object.fromEntries(rows.map((r) => [r.metric, { since: r.since, week: Number(r.week), weekWithToday: Number(r.week_with_today), latest: Number(r.latest ?? 0) }])) };
}

export async function visibilitySql(tx: SqlExecutor): Promise<VisibilityRow[]> {
  return tx.execute<VisibilityRow & Record<string, unknown>>(sql`select role::text as role, metric, dimension, visible from app.metric_visibility`);
}

export async function saveVisibilitySql(tx: SqlExecutor, accountId: string, role: MetricRole, rows: readonly VisibilityRow[]): Promise<"saved" | "forbidden"> {
  if (!(await isSuperAdminSql(tx, accountId))) return "forbidden";
  // Two admins saving the same role together: the second waits and replaces the first.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app.metric_visibility:${role}`}))`);
  const before = await tx.execute<VisibilityRow & Record<string, unknown>>(sql`delete from app.metric_visibility where role = ${role}::app.app_role returning metric, dimension, visible`);
  await tx.execute(sql`
    insert into app.metric_visibility (role, metric, dimension, visible, updated_by)
    select ${role}::app.app_role, metric, dimension, visible, ${accountId}::uuid
      from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as x(metric text, dimension text, visible boolean)`);
  const changed = (list: readonly VisibilityRow[]) => JSON.stringify({ role, changed: Object.fromEntries(list.map((r) => [choiceId(r.metric, r.dimension), r.visible])) });
  await tx.execute(sql`select app.write_audit('metric_visibility.updated', 'metric_visibility', null, null, null, ${changed(before)}::text::jsonb, ${changed(rows)}::text::jsonb, null)`);
  return "saved";
}
