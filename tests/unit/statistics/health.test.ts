import { describe, expect, it } from "vitest";
import { healthBand, healthScore, type HealthFacts } from "@/modules/statistics/domain/health";
import { MIN_NPS_ANSWERS, npsScore } from "@/modules/statistics/domain/nps";

const facts = (over: Partial<HealthFacts> = {}): HealthFacts => ({ activeCards: 100, activatedCards: 100, engagedCards: 100, activePartnerships: 4, partnershipsWithUse: 4, approvedUses: 200, ...over });

describe("healthScore", () => {
  it("is null for a school with no active card", () => {
    expect(healthScore(facts({ activeCards: 0, activatedCards: 0, engagedCards: 0 }))).toBeNull();
  });

  it("is 100 when every component is full", () => {
    expect(healthScore(facts())).toEqual({ total: 100, components: { activation: 25, engagement: 25, partners: 25, usage: 25 }, band: "healthy" });
  });

  it("scores each component out of 25 and sums them", () => {
    const s = healthScore(facts({ activatedCards: 50, engagedCards: 20, partnershipsWithUse: 1, approvedUses: 50 }));
    expect(s?.components).toEqual({ activation: 13, engagement: 5, partners: 6, usage: 6 });
    expect(s?.total).toBe(30);
    expect(s?.band).toBe("risk");
  });

  it("gives full usage points at 2 uses per card and never more", () => {
    expect(healthScore(facts({ approvedUses: 200 }))?.components.usage).toBe(25);
    expect(healthScore(facts({ approvedUses: 100 }))?.components.usage).toBe(13);
    expect(healthScore(facts({ approvedUses: 5000 }))?.components.usage).toBe(25);
    expect(healthScore(facts({ approvedUses: 0 }))?.components.usage).toBe(0);
  });

  it("scores zero partner points for a school with no active partnership", () => {
    expect(healthScore(facts({ activePartnerships: 0, partnershipsWithUse: 0 }))?.components.partners).toBe(0);
  });

  it("clamps a ratio above 1 (a count read a moment apart)", () => {
    expect(healthScore(facts({ activatedCards: 120 }))?.components.activation).toBe(25);
  });
});

describe("healthBand", () => {
  it("is healthy from 70, attention from 40 to 69 and risk below 40", () => {
    expect([100, 70].map(healthBand)).toEqual(["healthy", "healthy"]);
    expect([69, 40].map(healthBand)).toEqual(["attention", "attention"]);
    expect([39, 0].map(healthBand)).toEqual(["risk", "risk"]);
  });
});

describe("npsScore", () => {
  it("is null below 5 answers, so a single person is never visible", () => {
    expect(MIN_NPS_ANSWERS).toBe(5);
    expect(npsScore({ answers: 4, promoters: 4, detractors: 0 })).toBeNull();
    expect(npsScore({ answers: 0, promoters: 0, detractors: 0 })).toBeNull();
  });

  it("is %promoters minus %detractors, rounded", () => {
    expect(npsScore({ answers: 5, promoters: 5, detractors: 0 })).toBe(100);
    expect(npsScore({ answers: 5, promoters: 0, detractors: 5 })).toBe(-100);
    expect(npsScore({ answers: 10, promoters: 6, detractors: 2 })).toBe(40);
    expect(npsScore({ answers: 6, promoters: 2, detractors: 2 })).toBe(0);
    expect(npsScore({ answers: 7, promoters: 3, detractors: 1 })).toBe(29);
  });
});
