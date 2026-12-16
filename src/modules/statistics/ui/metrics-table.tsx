import { ChevronDown } from "lucide-react";
import { formatBrl } from "@/shared/domain/money";
import { METRIC_KEYS, metricDef, type MetricDef, type MetricKey } from "@/shared/domain/metrics";
import { Card } from "@/shared/ui/card";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { formatInteger } from "@/shared/ui/format";
import type { MetricsOverview } from "../application/metrics";

const day = (iso: string) => iso.split("-").reverse().join("/");

function duration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return seconds < 172_800 ? `${formatInteger(Math.round(seconds / 3600))} h` : `${formatInteger(Math.round(seconds / 86_400))} dias`;
}

const FORMAT: Record<MetricDef["unit"], (value: number) => string> = {
  count: formatInteger,
  cents: formatBrl,
  seconds: duration,
  ms: (v) => `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`,
  score: (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
};

const WINDOW = {
  stock: { field: "latest", label: "Fim do último dia" },
  flow: { field: "week", label: "7 dias, até ontem" },
  live: { field: "weekWithToday", label: "7 dias, com hoje" },
} as const;

/** The number of the last 7 days, or the last end-of-day one. An average divides two sums; with nothing to divide by there is no number. */
function valueOf(key: MetricKey, data: MetricsOverview): string {
  const def = metricDef(key);
  const read = (k: string) => data.totals[k]?.[WINDOW[def.kind].field] ?? 0;
  if (!def.per) return FORMAT[def.unit](read(key));
  const by = read(def.per);
  return by > 0 ? FORMAT[def.unit](read(key) / by) : "—";
}

const columns = (data: MetricsOverview): readonly Column<MetricKey>[] => [
  { key: "metric", header: "Métrica", hideOnCard: true, cell: (k) => metricDef(k).label },
  { key: "value", header: "Valor", align: "right", cell: (k) => <span className="tabular font-semibold">{valueOf(k, data)}</span> },
  { key: "when", header: "O que o valor mostra", cell: (k) => WINDOW[metricDef(k).kind].label },
  { key: "details", header: "Também separa por", hideOnCard: true, cell: (k) => Object.values(metricDef(k).dims).join(", ") || "—" },
  { key: "since", header: "Desde", cell: (k) => (data.totals[k] ? day(data.totals[k].since) : "Nenhum até agora") },
];

/** Closed at first: about a hundred metrics are too long to scroll on a phone. Native, so it needs no script. */
function Group({ name, keys, data }: { name: string; keys: readonly MetricKey[]; data: MetricsOverview }) {
  return (
    <Card>
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          <h2 className="text-title-md">{name} <span className="text-body-md font-normal text-muted-foreground">({keys.length} métricas)</span></h2>
          <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="pt-3">
          <DataTable caption={`Métricas de ${name}`} columns={columns(data)} rows={keys} rowKey={(k) => k} cardTitle={(k) => metricDef(k).label} />
        </div>
      </details>
    </Card>
  );
}

/** D174 — everything the platform collects, over every client, so the super admin can check it is working. */
export function MetricsTable({ data }: { data: MetricsOverview }) {
  const groups = [...new Set(METRIC_KEYS.map((k) => metricDef(k).group))];
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <Group key={group} name={group} keys={METRIC_KEYS.filter((k) => metricDef(k).group === group)} data={data} />
      ))}
    </div>
  );
}
