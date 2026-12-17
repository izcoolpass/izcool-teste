/**
 * What makes a unit of a network "need attention" on the network panel (D94). Pure: the read model
 * supplies the counts, this decides. The same thresholds as the platform overview where they overlap.
 */
import type { SchoolStatus } from "./school";

export const ATTENTION = {
  /** Active cards at or above this share of the plan's limit. */
  capacityRatio: 0.9,
  /** A current pending photo older than this is "stale". */
  stalePhotoHours: 48,
  /** Activated accounts below this share of active cards… */
  minActivation: 0.5,
  /** …once the school has been on the platform this long. */
  activationGraceDays: 30,
} as const;

export interface UnitHealthInput {
  members: number;
  memberLimit: number;
  activated: number;
  stalePhotos: number;
  /** Whole days since the school was registered. */
  ageDays: number;
}

export type UnitAlert =
  | { kind: "capacity"; members: number; memberLimit: number }
  | { kind: "stale_photos"; count: number }
  | { kind: "low_activation"; ratio: number };

export function activationRatio(u: Pick<UnitHealthInput, "members" | "activated">): number {
  return u.members > 0 ? u.activated / u.members : 0;
}

/** The unit's alerts, most urgent first (members waiting on a photo, then capacity, then activation). */
export function unitAlerts(u: UnitHealthInput): UnitAlert[] {
  const alerts: UnitAlert[] = [];
  if (u.stalePhotos > 0) alerts.push({ kind: "stale_photos", count: u.stalePhotos });
  if (u.memberLimit > 0 && u.members >= u.memberLimit * ATTENTION.capacityRatio) {
    alerts.push({ kind: "capacity", members: u.members, memberLimit: u.memberLimit });
  }
  const ratio = activationRatio(u);
  if (u.members > 0 && u.ageDays >= ATTENTION.activationGraceDays && ratio < ATTENTION.minActivation) {
    alerts.push({ kind: "low_activation", ratio });
  }
  return alerts;
}

/** D181 — a unit counts as "with a problem" when it is suspended or has an alert; a cancelled unit is closed, so it never does. */
export function unitHasProblem(u: UnitHealthInput & { status: SchoolStatus }): boolean {
  return u.status === "suspended" || (u.status !== "cancelled" && unitAlerts(u).length > 0);
}

/** D181 — a network's totals for the super admin: units, active cards against the sum of the limits, units with a problem. A cancelled unit is closed and counts nowhere. */
export function networkFigures(units: ReadonlyArray<UnitHealthInput & { status: SchoolStatus }>): { units: number; members: number; memberLimit: number; problems: number } {
  const open = units.filter((u) => u.status !== "cancelled");
  return {
    units: open.length,
    members: open.reduce((sum, u) => sum + u.members, 0),
    memberLimit: open.reduce((sum, u) => sum + u.memberLimit, 0),
    problems: open.filter(unitHasProblem).length,
  };
}
