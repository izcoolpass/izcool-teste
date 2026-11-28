import "server-only";
import type { StatisticsActor, StatisticsDeps } from "../application/ports";
import { privilegedStatisticsStore } from "./privileged-statistics-store";

export function statisticsDeps(): StatisticsDeps {
  return { store: privilegedStatisticsStore };
}

/** The session's actor, structurally typed so this module never imports identity. */
export function statisticsActor(actor: { accountId: string; profile: { kind: string; role?: string } }): StatisticsActor {
  return { accountId: actor.accountId, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}
