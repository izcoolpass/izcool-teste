import { NETWORK_PERIODS, type NetworkPeriod } from "@/modules/tenancy";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { pickScope } from "../domain/statistics";
import type { AdminStatistics, StatisticsActor, StatisticsDeps } from "./ports";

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
