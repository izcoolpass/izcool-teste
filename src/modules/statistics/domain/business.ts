/**
 * Business numbers (PRD 8.1) from subscriptions and payments, ready for any payment provider: nothing here
 * knows a gateway. Money is integer cents; a figure that cannot be computed is null, never zero.
 */
export const CYCLE_MONTHS = { monthly: 1, semester: 6, yearly: 12 } as const;
export type BillingCycle = keyof typeof CYCLE_MONTHS;
export type SubscriptionKind = "school_plan" | "dependent_pack";
export type SubscriptionState = "trialing" | "active" | "past_due" | "canceled";

/** Subscriptions grouped by kind, cycle and state, with the sum of their amounts in cents. */
export interface SubscriptionGroup {
  kind: SubscriptionKind;
  cycle: BillingCycle;
  status: SubscriptionState;
  count: number;
  amountCents: number;
}

/** What one amount of a cycle is worth per month: a semester over 6, a year over 12, rounded to the cent. */
export function monthlyCents(amountCents: number, cycle: BillingCycle): number {
  return Math.round(amountCents / CYCLE_MONTHS[cycle]);
}

/** Only these count towards the recurring revenue: a trial pays nothing yet, a cancelled one nothing any more. */
export const REVENUE_STATES: readonly SubscriptionState[] = ["active", "past_due"];

export interface Mrr {
  totalCents: number;
  schoolPlanCents: number;
  dependentPackCents: number;
}

export function mrrOf(groups: readonly SubscriptionGroup[]): Mrr {
  let schoolPlanCents = 0;
  let dependentPackCents = 0;
  for (const g of groups) {
    if (!REVENUE_STATES.includes(g.status)) continue;
    const month = monthlyCents(g.amountCents, g.cycle);
    if (g.kind === "school_plan") schoolPlanCents += month;
    else dependentPackCents += month;
  }
  return { totalCents: schoolPlanCents + dependentPackCents, schoolPlanCents, dependentPackCents };
}

/** Annual recurring revenue is twelve months of the MRR. */
export const arrCents = (mrrCents: number): number => mrrCents * 12;

/** Average revenue per paying school; null when there is none. */
export function arpuCents(mrrCents: number, payingSchools: number): number | null {
  return payingSchools > 0 ? Math.round(mrrCents / payingSchools) : null;
}

/** Cancelled in the period over active at its start; null when nothing was active at the start. */
export function churnRate(canceled: number, activeAtStart: number): number | null {
  return activeAtStart > 0 ? canceled / activeAtStart : null;
}

/**
 * The period's churn scaled to one month (linear, capped at 100%). shortcut: linear instead of compounding, fine
 * for the small rates a month holds; revisit when a period of a year or more is offered.
 */
export function monthlyChurn(rate: number | null, periodDays: number): number | null {
  if (rate === null) return null;
  return Math.min(1, (rate * 30) / Math.max(1, periodDays));
}

/** Lifetime value = ARPU over the monthly churn; null without an ARPU or without churn (it would be infinite). */
export function ltvCents(arpu: number | null, churnPerMonth: number | null): number | null {
  if (arpu === null || churnPerMonth === null || churnPerMonth <= 0) return null;
  return Math.round(arpu / churnPerMonth);
}

export interface BusinessFacts {
  groups: readonly SubscriptionGroup[];
  /** Schools with a paying school_plan subscription (the ARPU denominator). */
  payingSchools: number;
  churn: { canceled: number; activeAtStart: number; periodDays: number };
  overdue: { count: number; cents: number };
  /** The sum of the list price of each active school's plan (D132), with no billing behind it. */
  forecast: { cents: number; schools: number };
}

export interface BusinessMetrics {
  /** Every subscription of any state: zero means billing is not on yet. */
  subscriptions: number;
  mrrCents: number;
  arrCents: number;
  arpuCents: number | null;
  dependentPackCents: number;
  churn: { canceled: number; activeAtStart: number; rate: number | null };
  ltvCents: number | null;
  overdue: { count: number; cents: number };
  forecast: { cents: number; schools: number };
}

export function businessMetrics(facts: BusinessFacts): BusinessMetrics {
  const mrr = mrrOf(facts.groups);
  const rate = churnRate(facts.churn.canceled, facts.churn.activeAtStart);
  const arpu = arpuCents(mrr.totalCents, facts.payingSchools);
  return {
    subscriptions: facts.groups.reduce((sum, g) => sum + g.count, 0),
    mrrCents: mrr.totalCents,
    arrCents: arrCents(mrr.totalCents),
    arpuCents: arpu,
    dependentPackCents: mrr.dependentPackCents,
    churn: { canceled: facts.churn.canceled, activeAtStart: facts.churn.activeAtStart, rate },
    ltvCents: ltvCents(arpu, monthlyChurn(rate, facts.churn.periodDays)),
    overdue: facts.overdue,
    forecast: facts.forecast,
  };
}
