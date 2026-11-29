import "server-only";
import type { OwnStatisticsActor, StatisticsActor, StatisticsDeps } from "../application/ports";
import { ownScope } from "../domain/statistics";
import { privilegedStatisticsStore } from "./privileged-statistics-store";

export function statisticsDeps(): StatisticsDeps {
  return { store: privilegedStatisticsStore };
}

/** The session's actor, structurally typed so this module never imports identity. */
export function statisticsActor(actor: { accountId: string; profile: { kind: string; role?: string } }): StatisticsActor {
  return { accountId: actor.accountId, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}

/** A school or store profile reading its own numbers; the client comes from the verified profile. */
export function ownStatisticsActor(actor: { accountId: string; profile: { kind: string; role?: string; schoolId?: string | null; partnerId?: string | null } }): OwnStatisticsActor {
  return { accountId: actor.accountId, scope: ownScope(actor.profile) };
}
