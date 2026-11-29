import { CirclePause, CirclePlay, ShieldAlert, Store, Timer } from "lucide-react";
import { periodPhrase } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { AdminStatistics } from "../application/ports";
import { pauseDuration } from "../domain/statistics";

/** D142: pauses of school ↔ store partnerships, read from the status history. */
export function PausesBlock({ stats }: { stats: AdminStatistics }) {
  const p = stats.pauses;
  const span = periodPhrase(stats.period);
  return (
    <section aria-labelledby="stats-pauses" className="flex flex-col gap-3">
      <h2 id="stats-pauses" className="text-title-md">Pausas das parcerias</h2>
      <StatGrid columns={3}>
        <StatCard label={`Voltaram da pausa (${span})`} value={formatInteger(p.resumed)} icon={<CirclePlay />} />
        <StatCard
          label={`Tempo médio de pausa (${span})`}
          value={p.avgPauseSeconds === null ? "—" : pauseDuration(p.avgPauseSeconds)}
          icon={<Timer />}
          hint={p.avgPauseSeconds === null ? "nenhuma pausa terminou no período" : "pausas que terminaram no período"}
        />
        <StatCard label="Lojas pausadas pelo admin" value={formatInteger(p.storesPausedByAdmin)} icon={<ShieldAlert />} hint="agora" />
        <StatCard label="Lojas pausadas em todas as instituições" value={formatInteger(p.pausedEverywhere)} icon={<CirclePause />} hint="agora" />
        <StatCard label="Lojas pausadas só em algumas instituições" value={formatInteger(p.pausedSomewhere)} icon={<Store />} hint="agora" />
      </StatGrid>
      <Card>
        <CardHeader title="Pausadas agora" />
        {p.pausedNow.length === 0 ? (
          <EmptyState icon={<CirclePause />} title="Nenhuma parceria pausada" reason="Quando uma instituição ou loja pausar uma parceria, ela aparece aqui com a data." />
        ) : (
          <ul className="flex flex-col gap-2">
            {p.pausedNow.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-md">
                <span className="min-w-0">
                  <span className="font-semibold">{r.store}</span>
                  <span className="text-muted-foreground"> · {r.school}</span>
                </span>
                <span className="tabular shrink-0 text-muted-foreground">desde {formatDate(r.since)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
