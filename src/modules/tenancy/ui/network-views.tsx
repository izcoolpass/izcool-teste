import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatBrl } from "@/shared/domain/money";
import { Card, CardHeader } from "@/shared/ui/card";
import { cn } from "@/shared/ui/cn";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { Meter } from "@/shared/ui/stats";
import type { NetworkSchool } from "../application/read-models";
import { COMPARE_METRICS, compareUnits, NETWORK_PERIODS, periodPhrase, type CompareMetric, type NetworkView } from "../domain/network-report";

/** The panel's URL for a view; the default view has no query string. */
export function networkHref(path: string, view: NetworkView): Route {
  const params = new URLSearchParams();
  if (view.periodo !== "30d") params.set("periodo", view.periodo);
  if (view.comparar !== "ativacao") params.set("comparar", view.comparar);
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}

/** Single-choice chips as plain links: no JavaScript, back button and sharing work (manual § Chips). */
export function ChipLinks({ label, items }: { label: string; items: ReadonlyArray<{ key: string; text: ReactNode; href: Route; current: boolean }> }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2 print:hidden">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          scroll={false}
          aria-current={i.current ? "true" : undefined}
          className={cn(
            "inline-flex h-9 items-center rounded-full border border-border bg-card px-3.5 text-sm text-foreground hover:bg-subtle pointer-coarse:h-11",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
            i.current && "border-brand bg-brand-soft font-semibold text-brand-soft-foreground",
          )}
        >
          {i.text}
        </Link>
      ))}
    </nav>
  );
}

export function PeriodLinks({ path, view }: { path: string; view: NetworkView }) {
  const items = Object.entries(NETWORK_PERIODS).map(([key, p]) => ({
    key,
    text: p.label,
    href: networkHref(path, { ...view, periodo: key as NetworkView["periodo"] }),
    current: view.periodo === key,
  }));
  return <ChipLinks label="Período das validações e da economia" items={items} />;
}

function formatMetric(metric: CompareMetric, value: number): string {
  if (metric === "ativacao" || metric === "uso") return formatPercent(value);
  if (metric === "economia") return formatBrl(Math.round(value));
  return formatInteger(Math.round(value));
}

const NETWORK_LABEL: Record<CompareMetric, string> = {
  ativacao: "Ativação da rede",
  uso: "Uso do plano na rede",
  validacoes: "Média por unidade",
  economia: "Média por unidade",
};

/** Units side by side on one metric, best first, with the network's figure for reference. */
export function UnitComparison({ schools, view }: { schools: readonly NetworkSchool[]; view: NetworkView }) {
  if (schools.length < 2) return null;
  const { rows, network } = compareUnits(schools, view.comparar);
  const items = Object.entries(COMPARE_METRICS).map(([key, text]) => ({
    key,
    text,
    href: networkHref("/rede", { ...view, comparar: key as CompareMetric }),
    current: view.comparar === key,
  }));
  const timed = view.comparar === "validacoes" || view.comparar === "economia";
  return (
    <Card aria-labelledby="comparar">
      <CardHeader
        id="comparar"
        title="Comparar unidades"
        description={`${COMPARE_METRICS[view.comparar]}${timed ? ` ${periodPhrase(view.periodo)}` : ""} · ${NETWORK_LABEL[view.comparar]}: ${formatMetric(view.comparar, network)}`}
      />
      <div className="mt-3">
        <ChipLinks label="Comparar por" items={items} />
      </div>
      <ol className="mt-4 flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-body-md">
              <span className="min-w-0 truncate">
                <span className="tabular text-muted-foreground">{i + 1}º </span>
                <Link href={networkHref(`/rede/unidades/${r.id}`, view)} className="font-semibold text-brand-text underline-offset-2 hover:underline">
                  {r.name}
                </Link>
              </span>
              <span className="tabular font-semibold">{formatMetric(view.comparar, r.value)}</span>
            </div>
            <Meter label={`${COMPARE_METRICS[view.comparar]} de ${r.name}`} value={Math.round(r.share * 100)} max={100} />
          </li>
        ))}
      </ol>
    </Card>
  );
}
