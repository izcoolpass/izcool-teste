import { z } from "zod";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { METRIC_ROLES, type MetricRole } from "@/shared/domain/metrics";
import { overridesFor, visibleTo, type VisibilityRow } from "../domain/metric-visibility";
import type { StatisticsActor } from "./ports";

/** What one metric has so far, over every client. */
export interface MetricTotal {
  /** First day with a number (YYYY-MM-DD). */
  since: string;
  /** Sum of the last 7 whole days (flow): today is only collected tonight. */
  week: number;
  /** Sum of today and the 6 days before (live), so a count shows up right away. */
  weekWithToday: number;
  /** The last end-of-day snapshot (stock). */
  latest: number;
}
export interface MetricsOverview {
  /** The last day with an end-of-day snapshot; null before the first nightly run. */
  lastDay: string | null;
  totals: Record<string, MetricTotal>;
}

/** The viewer is re-checked as super admin inside the same transaction. */
export interface MetricsStore {
  overview(actor: StatisticsActor): Promise<MetricsOverview | "forbidden">;
  visibility(actor: StatisticsActor): Promise<VisibilityRow[] | "forbidden">;
  /** Replaces the role's differences and writes the audit row, in one transaction. */
  saveVisibility(actor: StatisticsActor, role: MetricRole, rows: readonly VisibilityRow[]): Promise<"saved" | "forbidden">;
}

export async function metricsOverview(store: MetricsStore, actor: StatisticsActor): Promise<Result<MetricsOverview>> {
  const data = actor.isSuperAdmin ? await store.overview(actor) : "forbidden";
  return data === "forbidden" ? fail("FORBIDDEN") : ok(data);
}

/** The ids one role sees now. */
export async function roleVisibility(store: MetricsStore, actor: StatisticsActor, role: MetricRole): Promise<Result<string[]>> {
  const rows = actor.isSuperAdmin ? await store.visibility(actor) : "forbidden";
  return rows === "forbidden" ? fail("FORBIDDEN") : ok([...visibleTo(role, rows)]);
}

const input = z.object({ role: z.enum(METRIC_ROLES), visible: z.array(z.string().max(100)).max(1000) });

export async function saveRoleVisibility(store: MetricsStore, actor: StatisticsActor, raw: { role: string; visible: string[] }): Promise<Result<{ visible: number }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", { message: "Não foi possível ler as escolhas. Atualize a página e tente de novo." });
  const { role } = parsed.data;
  const rows = overridesFor(role, new Set(parsed.data.visible));
  if ((await store.saveVisibility(actor, role, rows)) === "forbidden") return fail("FORBIDDEN");
  return ok({ visible: visibleTo(role, rows).size });
}
