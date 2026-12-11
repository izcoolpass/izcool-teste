import { CirclePause, CirclePlay, ShieldAlert, Store, Timer } from "lucide-react";
import { periodPhrase } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { AdminStatistics } from "../application/ports";
import { pauseDuration } from "../domain/statistics";

const PAUSED_BY = { school: "pausada pela instituição", partner: "pausada pela loja", platform: "pausada pela plataforma" } as const;

/** D142: pauses of school ↔ store partnerships, read from the status history. Each card says what it counts and over which period. */
export function PausesBlock({ stats }: { stats: AdminStatistics }) {
  const p = stats.pauses;
  const span = periodPhrase(stats.period);
  return (
    <section aria-labelledby="stats-pauses" className="flex flex-col gap-3">
      <h2 id="stats-pauses" className="text-title-md">Pausas das parcerias</h2>
      <StatGrid columns={3}>
        <StatCard
          label={`Parcerias pausadas ${span}`}
          value={formatInteger(p.started)}
          icon={<CirclePause />}
          hint={`${formatInteger(p.startedByStore)} pela própria loja e ${formatInteger(p.started - p.startedByStore)} pela instituição`}
        />
        <StatCard label={`Parcerias retomadas ${span}`} value={formatInteger(p.resumed)} icon={<CirclePlay />} hint="estavam pausadas e voltaram a ficar ativas" />
        <StatCard
          label={`Tempo médio de pausa ${span}`}
          value={p.avgPauseSeconds === null ? "—" : pauseDuration(p.avgPauseSeconds)}
          icon={<Timer />}
          hint={p.avgPauseSeconds === null ? "nenhuma pausa terminou no período" : "da pausa até a retomada ou o encerramento, nas pausas que terminaram no período"}
        />
        <StatCard label="Lojas pausadas pela plataforma" value={formatInteger(p.storesPausedByAdmin)} icon={<ShieldAlert />} hint="agora · a loja inteira sai do catálogo em todas as instituições" />
        <StatCard label="Lojas com todas as parcerias pausadas" value={formatInteger(p.pausedEverywhere)} icon={<CirclePause />} hint="agora · nenhuma parceria ativa, ao menos uma pausada" />
        <StatCard label="Lojas pausadas só em algumas instituições" value={formatInteger(p.pausedSomewhere)} icon={<Store />} hint="agora · pausada em ao menos uma, ativa em outra" />
      </StatGrid>
      <Card>
        <CardHeader title="Pausadas agora" description="As 10 pausas abertas há mais tempo, com quem pausou e o motivo." />
        {p.pausedNow.length === 0 ? (
          <EmptyState icon={<CirclePause />} title="Nenhuma parceria pausada" reason="Quando uma instituição ou loja pausar uma parceria, ela aparece aqui com a data e o motivo." />
        ) : (
          <ul className="flex flex-col gap-3">
            {p.pausedNow.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 text-body-md">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0">
                    <span className="font-semibold">{r.store}</span>
                    <span className="text-muted-foreground"> · {r.school}</span>
                  </span>
                  <span className="tabular shrink-0 text-muted-foreground">desde {formatDate(r.since)}</span>
                </div>
                <span className="text-muted-foreground">
                  {r.by ? PAUSED_BY[r.by] : "quem pausou não foi registrado"} · {r.reason ? `Motivo: ${r.reason}` : "sem motivo registrado"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
