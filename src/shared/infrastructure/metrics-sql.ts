import { sql } from "drizzle-orm";
import type { MetricHit } from "@/shared/domain/metrics";
import type { SqlExecutor } from "./db/executor";

/**
 * D174 — adds what just happened to today's totals, in one statement. `once` arrives already digested: the first hit of
 * the day for that subject counts, the others do not (the digests live in `rate_limit_hits`, cleaned every day).
 * Rows are written in a fixed order, so two requests never wait for each other in a circle.
 */
export async function countMetricsSql(tx: SqlExecutor, hits: readonly MetricHit[]): Promise<void> {
  const seen = new Set<string>();
  const items = hits
    .filter((h) => !h.once || (!seen.has(h.once) && seen.add(h.once)))
    .map((h) => ({ metric: h.metric, school: h.schoolId ?? null, partner: h.partnerId ?? null, benefit: h.benefitId ?? null, v: Math.round(h.value ?? 1), once: h.once ?? null, d: h.details ?? {} }));
  if (items.length === 0) return;
  await tx.execute(sql`
    with input as (
      select * from jsonb_to_recordset(${JSON.stringify(items)}::text::jsonb) as x(metric text, school uuid, partner uuid, benefit uuid, v bigint, once text, d jsonb)
    ), fresh as (
      insert into app.rate_limit_hits (bucket, key_digest, window_start)
      select 'metric.once', once, date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' from input where once is not null order by once
      on conflict do nothing returning key_digest
    ), counted as (
      select i.metric, coalesce(i.school, b.school_id) as school, coalesce(i.partner, b.partner_id) as partner, i.benefit, i.v, i.d
        from input i left join app.benefits b on b.id = i.benefit where i.once is null or i.once in (select key_digest from fresh)
    ), rows as (
      select metric, school, partner, benefit, '' as dimension, '' as detail, v from counted
      union all select metric, school, partner, benefit, e.key, e.value, v from counted cross join lateral jsonb_each_text(d) e where e.value <> ''
    )
    insert into app.metric_daily as m (day, metric, school_id, partner_id, benefit_id, dimension, detail, value)
    select (now() at time zone 'America/Sao_Paulo')::date, metric, school, partner, benefit, dimension, detail, sum(v)::bigint
      from rows group by metric, school, partner, benefit, dimension, detail order by metric, school, partner, benefit, dimension, detail
    on conflict on constraint metric_daily_key do update set value = m.value + excluded.value`);
}
