import { Clock, Gift, PiggyBank, Receipt, Users } from "lucide-react";
import { periodPhrase } from "@/modules/tenancy";
import { formatBrl } from "@/shared/domain/money";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatInteger } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { OwnStatistics } from "../application/ports";

/** School only (D144): the dependents now, and what they used in the period against their holders. Aggregates, no names. */
export function DependentsBlock({ stats }: { stats: Pick<OwnStatistics, "dependents" | "period"> }) {
  const d = stats.dependents;
  // Nothing to say while the feature is off and nobody ever asked.
  if (!d || (!d.enabled && d.active + d.pending === 0 && d.usage.dependents.uses === 0)) return null;
  const span = periodPhrase(stats.period);
  const rows = [
    { title: "Dependentes", uses: d.usage.dependents.uses, saved: d.usage.dependents.savedCents },
    { title: "Titulares", uses: d.usage.holders.uses, saved: d.usage.holders.savedCents },
  ];
  return (
    <section aria-labelledby="stats-dependents" className="flex flex-col gap-3">
      <h2 id="stats-dependents" className="text-title-md">Dependentes</h2>
      <StatGrid>
        <StatCard label="Dependentes ativos" value={formatInteger(d.active)} icon={<Users />} hint="agora" />
        <StatCard label="Pedidos aguardando" value={formatInteger(d.pending)} icon={<Clock />} hint="agora" />
        <StatCard label="Vagas grátis em uso" value={formatInteger(d.free)} icon={<Gift />} hint="agora" />
        <StatCard label="Vagas pagas em uso" value={formatInteger(d.paid)} icon={<Receipt />} hint="agora" />
      </StatGrid>
      <Card>
        <CardHeader title={`Uso e economia: dependentes e titulares (${span})`} description="Só os usos que valeram." />
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map((r) => (
            <div key={r.title} className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{r.title}</dt>
              <dd className="tabular font-semibold">{formatInteger(r.uses)} {r.uses === 1 ? "uso" : "usos"}</dd>
              <dd className="tabular flex items-center gap-1.5 font-semibold"><PiggyBank aria-hidden className="size-4" />{formatBrl(r.saved)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </section>
  );
}
