import { METRIC_KEYS, metricDef, type MetricKey, type MetricRole } from "@/shared/domain/metrics";

/** D174 — who sees which metric, and which details of it. The catalog gives the default; only the differences are stored. */
export interface VisibilityRow {
  role: MetricRole;
  metric: string;
  /** "" = the metric itself; otherwise one of its details. */
  dimension: string;
  visible: boolean;
}

/** Form and storage id of one choice: "uso.registros" or "uso.registros|hora". */
export const choiceId = (metric: string, dimension = "") => (dimension ? `${metric}|${dimension}` : metric);

/** Rows of a platform metric name no tenant the role could be limited to, so it can never be offered. */
export function canOffer(role: MetricRole, metric: MetricKey): boolean {
  const { scope } = metricDef(metric);
  if (scope === "platform") return false;
  return scope === "both" || scope === (role === "partner_owner" ? "partner" : "school");
}

const byDefault = (role: MetricRole, metric: MetricKey) => role !== "school_staff" && !metricDef(metric).offFor?.includes(role);

/** Every choice a role has, in the catalog's order, with its default. A detail follows its metric unless it was changed. */
export function choicesOf(role: MetricRole): Array<{ id: string; metric: MetricKey; dimension: string; byDefault: boolean }> {
  return METRIC_KEYS.filter((m) => canOffer(role, m)).flatMap((metric) =>
    ["", ...Object.keys(metricDef(metric).dims)].map((dimension) => ({ id: choiceId(metric, dimension), metric, dimension, byDefault: byDefault(role, metric) })));
}

/** The ids a role sees now. A detail of a hidden metric is never visible. Rows of metrics that left the catalog are ignored. */
export function visibleTo(role: MetricRole, rows: readonly VisibilityRow[]): Set<string> {
  const stored = new Map(rows.filter((r) => r.role === role).map((r) => [choiceId(r.metric, r.dimension), r.visible]));
  const on = new Set<string>();
  for (const c of choicesOf(role)) {
    if ((stored.get(c.id) ?? c.byDefault) && (c.dimension === "" || on.has(c.metric))) on.add(c.id);
  }
  return on;
}

/** What to store for a submitted form: the differences from the default. Unknown ids are dropped. */
export function overridesFor(role: MetricRole, checked: ReadonlySet<string>): VisibilityRow[] {
  return choicesOf(role).flatMap((c) => {
    const visible = checked.has(c.id) && (c.dimension === "" || checked.has(c.metric));
    return visible === c.byDefault ? [] : [{ role, metric: c.metric, dimension: c.dimension, visible }];
  });
}
