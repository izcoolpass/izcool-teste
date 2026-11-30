import { CircleDashed, HeartPulse } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Card, CardHeader } from "@/shared/ui/card";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import type { HealthRow, HealthStatistics } from "../application/ports";
import { COMPONENT_POINTS, HEALTH_BAND_LABEL, type HealthBand, type HealthComponents } from "../domain/health";

const TONE: Record<HealthBand, BadgeTone> = { healthy: "success", attention: "warning", risk: "danger" };

const COMPONENT_LABEL: Record<keyof HealthComponents, string> = {
  activation: "Ativação",
  engagement: "Uso do app",
  partners: "Parceiros ativos",
  usage: "Usos por carteirinha",
};

/** Color + icon + text: the band is always spelled out. */
function Band({ health }: { health: HealthRow["health"] }) {
  if (!health) return <Badge icon={<CircleDashed aria-hidden />}>Sem dados</Badge>;
  return <Badge tone={TONE[health.band]}>{HEALTH_BAND_LABEL[health.band]}</Badge>;
}

/** The four components as plain text, never as colour alone. */
function Components({ health }: { health: NonNullable<HealthRow["health"]> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-label-sm text-muted-foreground">
      {(Object.keys(COMPONENT_LABEL) as (keyof HealthComponents)[]).map((key) => (
        <li key={key}>
          {COMPONENT_LABEL[key]}: <span className="tabular font-semibold text-foreground">{health.components[key]}</span> de {COMPONENT_POINTS}
        </li>
      ))}
    </ul>
  );
}

function Score({ row, linked }: { row: HealthRow; linked: boolean }) {
  return (
    <li className="flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {linked ? (
          <Link href={`/admin/estatisticas?escola=${row.id}` as Route} className="font-semibold">
            {row.name}
          </Link>
        ) : (
          <span className="font-semibold">{row.name}</span>
        )}
        <span className="flex items-center gap-2">
          <span className="tabular font-semibold">{row.health ? `${row.health.total} de 100` : "—"}</span>
          <Band health={row.health} />
        </span>
      </div>
      {row.health ? <Components health={row.health} /> : <p className="text-label-sm text-muted-foreground">Sem carteirinha ativa para medir.</p>}
    </li>
  );
}

/** D151: the health score of one school (the narrowed view), or the ten schools most at risk of leaving. */
export function HealthBlock({ health }: { health: HealthStatistics | null }) {
  if (!health) return null;
  const single = health.school;
  return (
    <section aria-labelledby="stats-health" className="flex flex-col gap-3">
      <h2 id="stats-health" className="text-title-md">{single ? "Saúde da escola" : "Saúde das escolas"}</h2>
      <Card>
        <CardHeader
          title={single ? "Pontuação de 0 a 100" : "Escolas com maior risco de sair"}
          description="Últimos 30 dias: ativação, uso do app, parceiros com uso e usos por carteirinha valem 25 pontos cada. 70 ou mais é saudável, de 40 a 69 pede atenção, abaixo de 40 é risco."
        />
        {single ? (
          <ul className="flex flex-col gap-3"><Score row={single} linked={false} /></ul>
        ) : health.ranking.length === 0 ? (
          <EmptyState icon={<HeartPulse />} title="Nenhuma escola com carteirinha ativa" reason="Quando as escolas tiverem carteirinhas ativas, a pontuação e o ranking de risco aparecem aqui." />
        ) : (
          <ul className="flex flex-col gap-3">
            {health.ranking.map((row) => (
              <Score key={row.id} row={row} linked />
            ))}
          </ul>
        )}
        {!single && health.withoutData > 0 ? (
          <p className="mt-3 text-label-sm text-muted-foreground">
            {formatInteger(health.withoutData)} {health.withoutData === 1 ? "escola sem carteirinha ativa fica" : "escolas sem carteirinha ativa ficam"} fora do ranking.
          </p>
        ) : null}
      </Card>
    </section>
  );
}
