import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { healthRowsSql } from "../health-sql";
import { FLOWS, type FlowSource, type MetricSource } from "./flows";
import { HEALTH_METRICS, STOCKS } from "./stocks";

const TODAY = sql`(now() at time zone 'America/Sao_Paulo')::date`;
/** A use can be cancelled for 24 hours and an offline one arrives late: the last days are counted again. */
const RECOUNT_DAYS = 3;
/** D174: totals hold no personal data, so they stay five years. */
const KEEP = sql`interval '5 years'`;

const grain = (s: MetricSource) => sql`${s.school ?? sql`null::uuid`} as school_id, ${s.partner ?? sql`null::uuid`} as partner_id, ${s.benefit ?? sql`null::uuid`} as benefit_id, ${s.value ?? sql`1`} as v`;
const details = (dims: MetricSource["dims"]) => {
  const pairs = Object.entries(dims ?? {}).map(([key, value]) => sql`${key}::text, ${value}`);
  return pairs.length === 0 ? sql`'{}'::jsonb` : sql`jsonb_build_object(${sql.join(pairs, sql`, `)})`;
};

/** One total per day and tenant, plus one row per value of each detail. `source` yields day, school_id, partner_id, benefit_id, v, d. */
const insertFrom = (metric: string, source: SQL) => sql`
  with src as materialized (${source})
  insert into app.metric_daily (day, metric, school_id, partner_id, benefit_id, dimension, detail, value)
  select day, ${metric}::text, school_id, partner_id, benefit_id, '', '', round(sum(v))::bigint from src group by day, school_id, partner_id, benefit_id having sum(v) <> 0
  union all
  select day, ${metric}::text, school_id, partner_id, benefit_id, e.key, e.value, round(sum(v))::bigint
    from src cross join lateral jsonb_each_text(src.d) e where e.value <> '' group by day, school_id, partner_id, benefit_id, e.key, e.value having sum(v) <> 0
  on conflict on constraint metric_daily_key do nothing`;

/**
 * A metric with no row yet reads its whole history. After that, only the last days, counted from the last night that
 * worked: an outage of a week is filled in by the next good run. Re-running changes nothing.
 */
async function collectFlow(tx: SqlExecutor, metric: string, s: FlowSource): Promise<void> {
  const [row] = await tx.execute<{ since: string }>(sql`
    select (case when exists (select 1 from app.metric_daily where metric = ${metric}) then least(${TODAY}, (select max(day) from app.metric_days) + 1) - ${s.recountDays ?? RECOUNT_DAYS}::int else (${TODAY} - ${KEEP})::date end)::text as since`);
  const since = sql`${row!.since}::date`;
  await tx.execute(sql`delete from app.metric_daily where metric = ${metric} and day >= ${since}`);
  await tx.execute(insertFrom(metric, sql`
    select (${s.at} at time zone 'America/Sao_Paulo')::date as day, ${grain(s)}, ${details(s.dims)} as d from ${s.from}
     where ${s.at} >= (${since}::timestamp at time zone 'America/Sao_Paulo') and ${s.at} < (${TODAY}::timestamp at time zone 'America/Sao_Paulo') and ${s.where ?? sql`true`}`));
}

async function collectHealth(tx: SqlExecutor): Promise<void> {
  const scores = (await healthRowsSql(tx, null)).flatMap((r) => (r.health ? [{ id: r.id, total: r.health.total }] : []));
  await tx.execute(sql`
    insert into app.metric_daily (day, metric, school_id, value)
    select ${TODAY} - 1, m.metric, s.id, case when m.metric = ${HEALTH_METRICS[0]} then s.total else 1 end
      from jsonb_to_recordset(${JSON.stringify(scores)}::text::jsonb) as s(id uuid, total int) cross join (values (${HEALTH_METRICS[0]}::text), (${HEALTH_METRICS[1]}::text)) as m(metric)
    on conflict on constraint metric_daily_key do nothing`);
}

/**
 * The nightly collection (D174), in one transaction. The number of statements depends on the catalog, never on the data.
 * The end-of-day snapshot is taken once per day: `metric_days` says which days have one.
 */
export async function collectMetricsSql(tx: SqlExecutor): Promise<{ flows: number; stocks: number }> {
  // Two runs at once (a retry and the schedule) would count the same days together.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('app.metric_daily'))`);
  for (const [metric, source] of Object.entries(FLOWS)) await collectFlow(tx, metric, source);
  const firstToday = await tx.execute(sql`insert into app.metric_days (day) values (${TODAY} - 1) on conflict (day) do nothing returning day`);
  if (firstToday.length > 0) {
    for (const [metric, s] of Object.entries(STOCKS)) {
      await tx.execute(insertFrom(metric, sql`select ${TODAY} - 1 as day, ${grain(s)}, ${details(s.dims)} as d from ${s.from} where ${s.where ?? sql`true`}`));
    }
    await collectHealth(tx);
  }
  await tx.execute(sql`delete from app.metric_daily where day < ${TODAY} - ${KEEP}`);
  return { flows: Object.keys(FLOWS).length, stocks: firstToday.length > 0 ? Object.keys(STOCKS).length + HEALTH_METRICS.length : 0 };
}
