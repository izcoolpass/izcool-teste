import { sql } from "drizzle-orm";
import { decimalStringToCents } from "@/shared/domain/money";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { businessMetrics, type BillingCycle, type BusinessMetrics, type SubscriptionGroup, type SubscriptionKind, type SubscriptionState } from "../domain/business";
import { inCurrent, n, windowDays, type Win } from "./sql-window";

/**
 * D151, the "Negócio" block: five aggregates over app.subscriptions, app.payments and the schools' plans, each
 * read once. `gateway` is never read: any provider that writes these tables shows up the same way.
 */
export async function businessSql(tx: SqlExecutor, w: Win): Promise<BusinessMetrics> {
  const [groups, paying, churn, overdue, forecast] = await Promise.all([
    tx.execute<{ kind: SubscriptionKind; cycle: BillingCycle; status: SubscriptionState; count: number; amount: string }>(sql`
      select kind::text as kind, cycle::text as cycle, status::text as status, count(*)::int as count, coalesce(sum(amount), 0)::text as amount
        from app.subscriptions group by kind, cycle, status`),
    tx.execute(sql`
      select count(distinct school_id)::int as schools from app.subscriptions where kind = 'school_plan' and status in ('active', 'past_due')`),
    // Active at the start: created before the window, not cancelled before it, and past the trial (a trial pays nothing).
    tx.execute(sql`
      select (count(*) filter (where status = 'canceled' and ${inCurrent(sql`cancelled_at`, w)}))::int as canceled,
             (count(*) filter (where created_at < ${w.cs} and (cancelled_at is null or cancelled_at >= ${w.cs}) and (trial_ends_at is null or trial_ends_at < ${w.cs})))::int as at_start,
             ${windowDays(w)} as days
        from app.subscriptions where kind = 'school_plan'`),
    tx.execute(sql`select count(*)::int as count, coalesce(sum(amount), 0)::text as amount from app.payments where status = 'overdue'`),
    // D132: what the active schools' plans list for, per month, with no billing behind it.
    tx.execute(sql`
      select count(*)::int as schools, coalesce(sum(p.monthly_price), 0)::text as amount
        from app.schools s join app.plans p on p.id = s.plan_id where s.status = 'active'`),
  ]);
  return businessMetrics({
    groups: groups.map((g): SubscriptionGroup => ({ kind: g.kind, cycle: g.cycle, status: g.status, count: n(g.count), amountCents: decimalStringToCents(String(g.amount)) })),
    payingSchools: n(paying[0]?.schools),
    churn: { canceled: n(churn[0]?.canceled), activeAtStart: n(churn[0]?.at_start), periodDays: n(churn[0]?.days) },
    overdue: { count: n(overdue[0]?.count), cents: decimalStringToCents(String(overdue[0]?.amount ?? "0")) },
    forecast: { cents: decimalStringToCents(String(forecast[0]?.amount ?? "0")), schools: n(forecast[0]?.schools) },
  });
}
