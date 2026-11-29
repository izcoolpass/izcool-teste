import { NETWORK_PERIODS, type NetworkPeriod } from "@/modules/tenancy";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { pickScope } from "../domain/statistics";
import type { AdminStatistics, OwnStatistics, OwnStatisticsActor, StatisticsActor, StatisticsDeps } from "./ports";

const isPeriod = (v: unknown): v is NetworkPeriod => typeof v === "string" && Object.hasOwn(NETWORK_PERIODS, v);

/** `raw` is the page's searchParams: an unknown period means 30 days, an invalid scope is ignored. */
export function parseStatisticsQuery(raw: Record<string, unknown>) {
  return { period: isPeriod(raw.periodo) ? raw.periodo : "30d", scope: pickScope(raw) };
}

export async function adminStatistics(deps: StatisticsDeps, actor: StatisticsActor, raw: Record<string, unknown>): Promise<Result<AdminStatistics>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const { period, scope } = parseStatisticsQuery(raw);
  const data = await deps.store.read(actor, period, scope);
  if (data === "forbidden") return fail("FORBIDDEN");
  if (data === "not_found") return fail("NOT_FOUND");
  return ok({ ...data, period, scope });
}

/** A school's or a store's own numbers. Only the period comes from the URL; the client is the session's profile. */
export async function ownStatistics(deps: StatisticsDeps, actor: OwnStatisticsActor, raw: Record<string, unknown>): Promise<Result<OwnStatistics>> {
  const scope = actor.scope;
  if (!scope) return fail("FORBIDDEN");
  const { period } = parseStatisticsQuery(raw);
  const data = await deps.store.readOwn({ accountId: actor.accountId, scope }, period);
  if (data === "forbidden") return fail("FORBIDDEN");
  return ok({ ...data, period, scope });
}
