import { BadgeCheck, Building2, Camera, CreditCard, Gift, Handshake, Network, PiggyBank, Receipt, Store, UserCheck } from "lucide-react";
import { periodPhrase } from "@/modules/tenancy";
import { formatBrl } from "@/shared/domain/money";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { AdminStatistics, Pair, RankRow } from "../application/ports";
import { growth } from "../domain/statistics";

/** Variation against the previous period of the same length; no trend when there was nothing to compare with. */
function compare(pair: Pair) {
  const g = growth(pair.current, pair.previous);
  if (g === null) return { hint: "sem período anterior para comparar" };
  if (g === 0) return { hint: "igual ao período anterior" };
  // The sign is in the text: the arrow is hidden from screen readers.
  return { trend: { direction: g > 0 ? ("up" as const) : ("down" as const), text: `${g > 0 ? "+" : "−"}${formatPercent(Math.abs(g))}` }, hint: "contra o período anterior" };
}

export function ClientsBlock({ stats }: { stats: AdminStatistics }) {
  const { clients, cards } = stats;
  return (
    <section aria-labelledby="stats-clients" className="flex flex-col gap-3">
      <h2 id="stats-clients" className="text-title-md">Clientes e carteirinhas</h2>
      <StatGrid>
        {clients ? (
          <>
            <StatCard label="Instituições ativas e em teste" value={formatInteger(clients.schools)} icon={<Building2 />} />
            <StatCard label="Lojas ativas" value={formatInteger(clients.stores)} icon={<Store />} />
            <StatCard label="Redes ativas" value={formatInteger(clients.networks)} icon={<Network />} />
          </>
        ) : null}
        <StatCard label="Carteirinhas ativas" value={formatInteger(cards.active)} icon={<CreditCard />} hint="agora" />
        <StatCard label="Ativadas por uma conta" value={formatInteger(cards.activated)} icon={<UserCheck />} hint="agora" />
        <StatCard label="Com foto aprovada" value={formatInteger(cards.withPhoto)} icon={<Camera />} hint="agora" />
      </StatGrid>
    </section>
  );
}

export function UsageBlock({ stats }: { stats: Pick<AdminStatistics, "usage" | "period"> }) {
  const { uses, savedCents, courtesies } = stats.usage;
  const span = periodPhrase(stats.period);
  return (
    <section aria-labelledby="stats-usage" className="flex flex-col gap-3">
      <h2 id="stats-usage" className="text-title-md">Uso e economia</h2>
      <StatGrid columns={3}>
        <StatCard label={`Usos que valeram (${span})`} value={formatInteger(uses.current)} icon={<Receipt />} {...compare(uses)} />
        <StatCard label={`Economia somada (${span})`} value={formatBrl(savedCents.current)} icon={<PiggyBank />} {...compare(savedCents)} />
        <StatCard label={`Cortesias (${span})`} value={formatInteger(courtesies.current)} icon={<Gift />} {...compare(courtesies)} />
      </StatGrid>
    </section>
  );
}

export function RankList({ title, rows }: { title: string; rows: RankRow[] }) {
  return (
    <Card>
      <CardHeader title={title} />
      {rows.length === 0 ? (
        <EmptyState icon={<Receipt />} title="Nenhum uso no período" reason="Quando houver usos, os mais usados aparecem aqui." />
      ) : (
        <ol className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3 text-body-md">
              <span className="min-w-0">
                <span className="tabular text-muted-foreground">{i + 1}. </span>
                <span className="font-semibold">{r.name}</span>
                {r.detail ? <span className="text-muted-foreground"> · {r.detail}</span> : null}
              </span>
              <span className="tabular shrink-0 font-semibold">{formatInteger(r.uses)} usos</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function RankingBlock({ stats }: { stats: AdminStatistics }) {
  const span = periodPhrase(stats.period);
  return (
    <section aria-labelledby="stats-ranking" className="flex flex-col gap-3">
      <h2 id="stats-ranking" className="text-title-md">Ranking ({span})</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <RankList title="Instituições com mais usos" rows={stats.ranking.schools} />
        <RankList title="Lojas com mais usos" rows={stats.ranking.stores} />
        <RankList title="Ofertas com mais usos" rows={stats.ranking.offers} />
      </div>
    </section>
  );
}

export function PartnershipsBlock({ stats }: { stats: AdminStatistics }) {
  const p = stats.partnerships;
  const span = periodPhrase(stats.period);
  return (
    <section aria-labelledby="stats-partnerships" className="flex flex-col gap-3">
      <h2 id="stats-partnerships" className="text-title-md">Parcerias</h2>
      <StatGrid>
        <StatCard label={`Novas (${span})`} value={formatInteger(p.started)} icon={<Handshake />} />
        <StatCard label={`Encerradas (${span})`} value={formatInteger(p.ended)} icon={<Handshake />} />
        <StatCard label="Pausadas" value={formatInteger(p.paused)} icon={<Handshake />} hint="agora" />
        <StatCard label="Ofertas aguardando aprovação" value={formatInteger(p.pendingOffers)} icon={<BadgeCheck />} hint="agora" />
      </StatGrid>
    </section>
  );
}
