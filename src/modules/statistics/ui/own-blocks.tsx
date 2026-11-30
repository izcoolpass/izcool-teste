import { Camera, Clock, CreditCard, UserCheck, Users } from "lucide-react";
import { periodPhrase } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { Meter, StatCard, StatGrid } from "@/shared/ui/stats";
import type { OwnStatistics } from "../application/ports";
import { HOUR_BANDS, WEEKDAYS } from "../domain/statistics";
import { RankList } from "./statistics-blocks";

/** School only: its cards right now. */
export function CardsBlock({ cards }: { cards: NonNullable<OwnStatistics["cards"]> }) {
  return (
    <section aria-labelledby="stats-cards" className="flex flex-col gap-3">
      <h2 id="stats-cards" className="text-title-md">Carteirinhas</h2>
      <StatGrid columns={3}>
        <StatCard label="Carteirinhas ativas" value={formatInteger(cards.active)} icon={<CreditCard />} hint="agora" />
        <StatCard label="Ativadas por uma conta" value={formatInteger(cards.activated)} icon={<UserCheck />} hint="agora" />
        <StatCard label="Com foto aprovada" value={formatInteger(cards.withPhoto)} icon={<Camera />} hint="agora" />
      </StatGrid>
    </section>
  );
}

/** School: stores and offers. Store: institutions, offers and attendants. Names of clients and staff only, never of members. */
export function OwnRankingBlock({ stats }: { stats: OwnStatistics }) {
  const span = periodPhrase(stats.period);
  const { schools, stores, offers, staff } = stats.ranking;
  const lists =
    stats.scope.kind === "loja"
      ? [
          { title: "Instituições com mais usos", rows: schools },
          { title: "Ofertas com mais usos", rows: offers },
          { title: "Atendentes com mais usos", rows: staff },
        ]
      : [
          { title: "Lojas com mais usos", rows: stores },
          { title: "Ofertas com mais usos", rows: offers },
        ];
  return (
    <section aria-labelledby="stats-ranking" className="flex flex-col gap-3">
      <h2 id="stats-ranking" className="text-title-md">Ranking ({span})</h2>
      <div className={lists.length === 3 ? "grid gap-4 lg:grid-cols-3" : "grid gap-4 lg:grid-cols-2"}>
        {lists.map((l) => (
          <RankList key={l.title} title={l.title} rows={l.rows} />
        ))}
      </div>
    </section>
  );
}

function Bars({ title, labels, values }: { title: string; labels: readonly string[]; values: number[] }) {
  const max = Math.max(...values);
  return (
    <Card>
      <CardHeader title={title} />
      <ul className="flex flex-col gap-2">
        {labels.map((label, i) => (
          <li key={label} className="grid grid-cols-[5rem_1fr_3rem] items-center gap-3 text-body-md">
            <span className="text-muted-foreground">{label}</span>
            <Meter label={`${title}: ${label}`} value={values[i] ?? 0} max={max} />
            <span className="tabular text-right font-semibold">{formatInteger(values[i] ?? 0)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Store only: when the uses happen, to plan the counter staff. */
export function RhythmBlock({ stats }: { stats: OwnStatistics }) {
  if (!stats.rhythm) return null;
  const { byWeekday, byBand } = stats.rhythm;
  const empty = byWeekday.every((v) => v === 0);
  return (
    <section aria-labelledby="stats-rhythm" className="flex flex-col gap-3">
      <h2 id="stats-rhythm" className="text-title-md">Quando usam ({periodPhrase(stats.period)})</h2>
      {empty ? (
        <EmptyState icon={<Clock />} title="Nenhum uso no período" reason="Quando houver usos no balcão, os dias e horários de mais movimento aparecem aqui." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Bars title="Por dia da semana" labels={WEEKDAYS} values={byWeekday} />
          <Bars title="Por horário" labels={HOUR_BANDS} values={byBand} />
        </div>
      )}
    </section>
  );
}

/** Store only: how many different cards used an offer in the period (a person who came three times counts once). */
export function CustomersBlock({ stats }: { stats: OwnStatistics }) {
  if (stats.customers === null) return null;
  return (
    <section aria-labelledby="stats-customers" className="flex flex-col gap-3">
      <h2 id="stats-customers" className="text-title-md">Clientes ({periodPhrase(stats.period)})</h2>
      <StatGrid columns={3}>
        <StatCard label="Clientes únicos" value={formatInteger(stats.customers)} icon={<Users />} hint="carteirinhas diferentes com ao menos um uso" />
      </StatGrid>
    </section>
  );
}
