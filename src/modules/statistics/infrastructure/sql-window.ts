import { sql, type SQL } from "drizzle-orm";
import { NETWORK_PERIODS, REPORT_TIME_ZONE, type NetworkPeriod } from "@/modules/tenancy";
import type { StatisticsScope } from "../domain/statistics";

/**
 * The window of a read: current [cs, ce) and the previous one [ps, pe) of the same length. `ce` is null for the
 * rolling periods (up to now, no upper bound: rows written in the same transaction still count) and the first day
 * of the next month for a report month.
 */
export interface Win {
  cs: SQL;
  ce: SQL | null;
  ps: SQL;
  pe: SQL;
}

/** What an own-statistics read is asked for: a rolling period of the screen, or one whole month of the report. */
export type WindowQuery = NetworkPeriod | { month: string };

/**
 * Days: N days back (as the network panel). "Este mês": since the 1st in São Paulo; the previous window is the
 * previous month up to the same elapsed time.
 */
export function windows(period: NetworkPeriod): Win {
  const days = NETWORK_PERIODS[period].days;
  if (days === null) {
    const cs = sql`(date_trunc('month', now() at time zone ${REPORT_TIME_ZONE}) at time zone ${REPORT_TIME_ZONE})`;
    const ps = sql`((date_trunc('month', now() at time zone ${REPORT_TIME_ZONE}) - interval '1 month') at time zone ${REPORT_TIME_ZONE})`;
    return { cs, ce: null, ps, pe: sql`least(${ps} + (now() - ${cs}), ${cs})` };
  }
  return { cs: sql`(now() - make_interval(days => ${days}))`, ce: null, ps: sql`(now() - make_interval(days => ${days * 2}))`, pe: sql`(now() - make_interval(days => ${days}))` };
}

/** A whole calendar month in São Paulo ("YYYY-MM", already validated by the caller) against the one before it. */
export function monthWindow(month: string): Win {
  const [year = 1970, number = 1] = month.split("-").map(Number);
  const first = sql`make_date(${year}::int, ${number}::int, 1)`;
  const at = (day: SQL) => sql`(${day}::timestamp at time zone ${REPORT_TIME_ZONE})`;
  return { cs: at(first), ce: at(sql`(${first} + interval '1 month')`), ps: at(sql`(${first} - interval '1 month')`), pe: at(first) };
}

export const windowOf = (query: WindowQuery): Win => (typeof query === "string" ? windows(query) : monthWindow(query.month));

/** Length of the current window in days, for rates that are scaled to a month. */
export function windowDays(w: Win): SQL {
  return sql`greatest(1, extract(epoch from (${w.ce ?? sql`now()`} - ${w.cs})) / 86400)::float8`;
}

/** `col` inside the current window. */
export function inCurrent(col: SQL, w: Win): SQL {
  return w.ce ? sql`${col} >= ${w.cs} and ${col} < ${w.ce}` : sql`${col} >= ${w.cs}`;
}

/** Filter on rows that carry school_id and/or partner_id. */
export function scoped(scope: StatisticsScope | null, school: SQL, partner: SQL): SQL {
  if (!scope) return sql`true`;
  if (scope.kind === "escola") return sql`${school} = ${scope.id}::uuid`;
  if (scope.kind === "loja") return sql`${partner} = ${scope.id}::uuid`;
  return sql`${school} in (select id from app.schools where network_id = ${scope.id}::uuid)`;
}

export const n = (v: unknown): number => Number(v ?? 0);
