import { describe, expect, it } from "vitest";
import { arpuCents, arrCents, businessMetrics, churnRate, ltvCents, monthlyChurn, monthlyCents, mrrOf, type BusinessFacts, type SubscriptionGroup } from "@/modules/statistics/domain/business";

const group = (g: Partial<SubscriptionGroup>): SubscriptionGroup => ({ kind: "school_plan", cycle: "monthly", status: "active", count: 1, amountCents: 5000, ...g });
const facts = (over: Partial<BusinessFacts> = {}): BusinessFacts => ({
  groups: [],
  payingSchools: 0,
  churn: { canceled: 0, activeAtStart: 0, periodDays: 30 },
  overdue: { count: 0, cents: 0 },
  forecast: { cents: 0, schools: 0 },
  ...over,
});

describe("monthly normalisation", () => {
  it("divides a semester by 6 and a year by 12, rounded to the cent", () => {
    expect(monthlyCents(990, "monthly")).toBe(990);
    expect(monthlyCents(4990, "semester")).toBe(832);
    expect(monthlyCents(8990, "yearly")).toBe(749);
    expect(monthlyCents(0, "yearly")).toBe(0);
  });

  it("counts only active and past_due subscriptions, split by kind", () => {
    const mrr = mrrOf([
      group({ amountCents: 5000 }),
      group({ status: "past_due", cycle: "semester", amountCents: 60000 }),
      group({ status: "trialing", amountCents: 99999 }),
      group({ status: "canceled", amountCents: 99999 }),
      group({ kind: "dependent_pack", cycle: "yearly", amountCents: 8990 }),
    ]);
    expect(mrr).toEqual({ totalCents: 5000 + 10000 + 749, schoolPlanCents: 15000, dependentPackCents: 749 });
  });

  it("ARR is twelve times the MRR", () => {
    expect(arrCents(15749)).toBe(188988);
    expect(arrCents(0)).toBe(0);
  });
});

describe("ARPU, churn and LTV edges", () => {
  it("ARPU is null without a paying school", () => {
    expect(arpuCents(10000, 0)).toBeNull();
    expect(arpuCents(10000, 3)).toBe(3333);
  });

  it("churn is null when nothing was active at the start", () => {
    expect(churnRate(0, 0)).toBeNull();
    expect(churnRate(1, 0)).toBeNull();
    expect(churnRate(1, 4)).toBe(0.25);
  });

  it("scales the period's churn to a month and caps it at 100%", () => {
    expect(monthlyChurn(0.1, 30)).toBeCloseTo(0.1);
    expect(monthlyChurn(0.3, 90)).toBeCloseTo(0.1);
    expect(monthlyChurn(0.1, 7)).toBeCloseTo(0.4286, 3);
    expect(monthlyChurn(0.9, 7)).toBe(1);
    expect(monthlyChurn(0.1, 0)).toBe(1);
    expect(monthlyChurn(null, 30)).toBeNull();
  });

  it("LTV is only defined with an ARPU and a churn above zero", () => {
    expect(ltvCents(5000, 0.05)).toBe(100000);
    expect(ltvCents(5000, 0)).toBeNull();
    expect(ltvCents(5000, null)).toBeNull();
    expect(ltvCents(null, 0.05)).toBeNull();
  });
});

describe("businessMetrics", () => {
  it("with no subscriptions has zero money, null ratios and keeps the forecast of the plans", () => {
    const m = businessMetrics(facts({ forecast: { cents: 17000, schools: 2 } }));
    expect(m).toMatchObject({ subscriptions: 0, mrrCents: 0, arrCents: 0, arpuCents: null, ltvCents: null, dependentPackCents: 0, forecast: { cents: 17000, schools: 2 } });
    expect(m.churn.rate).toBeNull();
  });

  it("puts the pieces together: MRR 100,00 over 2 schools, one of 4 cancelled in 30 days", () => {
    const m = businessMetrics(
      facts({
        groups: [group({ count: 2, amountCents: 10000 }), group({ status: "canceled", amountCents: 5000 })],
        payingSchools: 2,
        churn: { canceled: 1, activeAtStart: 4, periodDays: 30 },
        overdue: { count: 2, cents: 3000 },
      }),
    );
    expect(m.subscriptions).toBe(3);
    expect([m.mrrCents, m.arrCents, m.arpuCents]).toEqual([10000, 120000, 5000]);
    expect(m.churn).toEqual({ canceled: 1, activeAtStart: 4, rate: 0.25 });
    expect(m.ltvCents).toBe(20000);
    expect(m.overdue).toEqual({ count: 2, cents: 3000 });
  });

  it("shows no LTV when nobody cancelled", () => {
    const m = businessMetrics(facts({ groups: [group({})], payingSchools: 1, churn: { canceled: 0, activeAtStart: 3, periodDays: 30 } }));
    expect(m.churn.rate).toBe(0);
    expect(m.ltvCents).toBeNull();
  });
});
