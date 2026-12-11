import { BadgePercent, Clock, GraduationCap, MessageSquareHeart, PiggyBank, Receipt, Ticket, UsersRound } from "lucide-react";
import { formatBrl } from "@/shared/domain/money";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDateTimeShort, formatInteger } from "@/shared/ui/format";
import { StatGrid } from "@/shared/ui/stats";
import type { StorePainelSummary } from "../application/painel-summary";
import { MIN_NPS_ANSWERS } from "../domain/nps";
import { PainelSection, PainelTile, variationTrend } from "./painel-tile";

const waiting = (count: number, text: string) => <Badge tone="warning" icon={<Clock aria-hidden />}>{`${formatInteger(count)} ${text}`}</Badge>;

/** The store owner's Painel: the month at a glance, each number opening the page with the full data. Counts only. */
export function StorePainelBlocks({ summary: s }: { summary: StorePainelSummary }) {
  const uses = variationTrend(s.uses.variation);
  return (
    <>
      <PainelSection id="painel-loja" title="Resumo da loja" action={<ButtonLink href={s.statisticsHref} size="sm" variant="ghost">Ver estatísticas</ButtonLink>}>
        <StatGrid columns={3}>
          <PainelTile href={s.uses.href} linkText="Ver histórico" label="Usos neste mês" value={formatInteger(s.uses.thisMonth)} icon={<Ticket />} trend={uses.trend} hint={`${uses.hint} · mês passado: ${formatInteger(s.uses.lastMonth)}`} />
          <PainelTile href={s.uses.href} linkText="Ver histórico" label="Economia dos clientes no mês" value={formatBrl(s.uses.savedThisMonthCents)} icon={<PiggyBank />} />
          <PainelTile href={s.offers.href} linkText="Ver ofertas" label="Ofertas ativas" value={formatInteger(s.offers.active)} icon={<BadgePercent />} hint={s.offers.awaitingApproval > 0 ? waiting(s.offers.awaitingApproval, "aguardando aprovação") : "Nenhuma aguardando aprovação"} />
          <PainelTile href={s.partnerships.href} linkText="Ver instituições" label="Instituições parceiras ativas" value={formatInteger(s.partnerships.active)} icon={<GraduationCap />} hint={s.partnerships.pendingInvites > 0 ? waiting(s.partnerships.pendingInvites, s.partnerships.pendingInvites === 1 ? "convite para aceitar" : "convites para aceitar") : "Nenhum convite esperando"} />
          <PainelTile href={s.attendants.href} linkText="Ver equipe" label="Atendentes ativos" value={formatInteger(s.attendants.active)} icon={<UsersRound />} />
          <PainelTile
            href={s.nps?.href ?? s.statisticsHref}
            linkText="Ver estatísticas"
            label="NPS (30 dias)"
            value={s.nps ? (s.nps.score > 0 ? `+${s.nps.score}` : String(s.nps.score)) : "—"}
            icon={<MessageSquareHeart />}
            hint={s.nps ? `${formatInteger(s.nps.answers)} respostas · de -100 a 100` : `Aparece com ${MIN_NPS_ANSWERS} respostas ou mais`}
          />
        </StatGrid>
      </PainelSection>
      <Card aria-labelledby="ultimos-usos">
        <CardHeader id="ultimos-usos" title="Últimos usos" action={<ButtonLink href={s.lastUses.href} size="sm" variant="secondary">Ver histórico</ButtonLink>} />
        {s.lastUses.rows.length === 0 ? (
          <EmptyState icon={<Receipt />} title="Nenhum uso ainda" reason="Quando um atendente registrar um desconto no balcão, ele aparece aqui." />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {s.lastUses.rows.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{u.benefitTitle ?? "Oferta"}</p>
                  {u.schoolName ? <p className="text-body-md text-muted-foreground">{u.schoolName}</p> : null}
                </div>
                <span className="tabular text-body-md text-muted-foreground">{formatDateTimeShort(u.at, u.timeZone)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
