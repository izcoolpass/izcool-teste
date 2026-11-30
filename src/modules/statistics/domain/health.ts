/**
 * School health score (PRD 8.1): four components of 25 points over the last 30 days. Pure: the facts come from
 * one aggregated query, and the same function is unit-tested at the edges.
 */
export const COMPONENT_POINTS = 25;
/** Approved uses per active card per month that earn the full 25 points. */
export const FULL_USES_PER_CARD = 2;

export interface HealthFacts {
  activeCards: number;
  /** Active cards that have an account (the person activated it). */
  activatedCards: number;
  /** Active cards whose account was seen, or that used a benefit, in the last 30 days. */
  engagedCards: number;
  activePartnerships: number;
  /** Active partnerships with at least one approved use in the last 30 days. */
  partnershipsWithUse: number;
  approvedUses: number;
}

export interface HealthComponents {
  activation: number;
  engagement: number;
  partners: number;
  usage: number;
}

export type HealthBand = "healthy" | "attention" | "risk";

export interface HealthScore {
  /** 0 to 100: the sum of the four components, each already rounded, so the numbers on screen add up. */
  total: number;
  components: HealthComponents;
  band: HealthBand;
}

/** Bands: 70 and above is healthy, 40 to 69 needs attention, below 40 is at risk of leaving. */
export function healthBand(total: number): HealthBand {
  if (total >= 70) return "healthy";
  return total >= 40 ? "attention" : "risk";
}

export const HEALTH_BAND_LABEL: Record<HealthBand, string> = { healthy: "Saudável", attention: "Atenção", risk: "Risco" };

const points = (ratio: number) => Math.round(COMPONENT_POINTS * Math.min(1, Math.max(0, ratio)));
const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** Null when the school has no active card: there is nothing to measure ("sem dados"). */
export function healthScore(facts: HealthFacts): HealthScore | null {
  if (facts.activeCards <= 0) return null;
  const components: HealthComponents = {
    activation: points(share(facts.activatedCards, facts.activeCards)),
    engagement: points(share(facts.engagedCards, facts.activeCards)),
    partners: points(share(facts.partnershipsWithUse, facts.activePartnerships)),
    usage: points(share(facts.approvedUses, facts.activeCards) / FULL_USES_PER_CARD),
  };
  const total = components.activation + components.engagement + components.partners + components.usage;
  return { total, components, band: healthBand(total) };
}
