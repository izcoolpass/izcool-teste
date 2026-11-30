import { Banknote, CalendarClock, CircleDollarSign, Gift, Repeat, TrendingDown, TriangleAlert, Users, Wallet } from "lucide-react";
import { formatBrl } from "@/shared/domain/money";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { BusinessMetrics } from "../domain/business";

const DASH = "—";
const money = (cents: number | null) => (cents === null ? DASH : formatBrl(cents));

/** What the plans list for, per month, whether or not any billing is on (D132). */
function Forecast({ forecast }: { forecast: BusinessMetrics["forecast"] }) {
  return (
    <StatCard
      label="Previsto pelos planos"
      value={formatBrl(forecast.cents)}
      icon={<CalendarClock />}
      hint={`previsto, sem cobrança · ${formatInteger(forecast.schools)} ${forecast.schools === 1 ? "escola ativa" : "escolas ativas"}`}
    />
  );
}

/** D151, "Negócio": MRR, ARR, ARPU, dependent packs, churn, LTV and overdue, from subscriptions and payments (any provider). */
export function BusinessBlock({ business }: { business: BusinessMetrics | null }) {
  if (!business) return null;
  const { churn } = business;
  return (
    <section aria-labelledby="stats-business" className="flex flex-col gap-3">
      <h2 id="stats-business" className="text-title-md">Negócio</h2>
      {business.subscriptions === 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <EmptyState icon={<Wallet />} title="Cobrança ainda não ligada" reason="Estes números aparecem quando a cobrança começar." />
          <Forecast forecast={business.forecast} />
        </div>
      ) : (
        <>
          <StatGrid>
            <StatCard label="Receita mensal recorrente (MRR)" value={formatBrl(business.mrrCents)} icon={<Repeat />} hint="assinaturas ativas e em atraso, por mês" />
            <StatCard label="Receita anual recorrente (ARR)" value={formatBrl(business.arrCents)} icon={<Banknote />} hint="12 vezes o MRR" />
            <StatCard label="Receita média por escola (ARPU)" value={money(business.arpuCents)} icon={<Users />} hint="por escola com plano pago" />
            <StatCard label="Pacotes de dependentes" value={formatBrl(business.dependentPackCents)} icon={<Gift />} hint="por mês" />
          </StatGrid>
          <StatGrid columns={3}>
            <StatCard
              label="Cancelamentos no período (churn)"
              value={churn.rate === null ? DASH : formatPercent(churn.rate)}
              icon={<TrendingDown />}
              hint={churn.rate === null ? "sem planos ativos no início do período" : `${formatInteger(churn.canceled)} de ${formatInteger(churn.activeAtStart)} planos ativos no início`}
            />
            <StatCard
              label="Valor médio de um cliente (LTV)"
              value={money(business.ltvCents)}
              icon={<CircleDollarSign />}
              hint={business.ltvCents === null ? "só aparece quando há cancelamentos no período" : "ARPU dividido pelo churn mensal"}
            />
            <StatCard
              label="Inadimplência"
              value={formatBrl(business.overdue.cents)}
              icon={<TriangleAlert />}
              hint={`${formatInteger(business.overdue.count)} ${business.overdue.count === 1 ? "pagamento" : "pagamentos"} em atraso`}
            />
          </StatGrid>
          <StatGrid columns={3}>
            <Forecast forecast={business.forecast} />
          </StatGrid>
        </>
      )}
    </section>
  );
}
