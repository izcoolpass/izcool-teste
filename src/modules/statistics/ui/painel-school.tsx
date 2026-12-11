import { CircleAlert, Handshake, IdCard, PiggyBank, Ticket, UserCheck, UsersRound } from "lucide-react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { formatBrl } from "@/shared/domain/money";
import { Badge } from "@/shared/ui/badge";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { SchoolPainelSummary } from "../application/painel-summary";
import { PainelSection, PainelTile } from "./painel-tile";

/** The plan's use: the limit counts students and employees only (dependents are left out). */
export function planHint(counted: number, limit: number): { text: string; full: boolean } {
  if (limit <= 0) return { text: "Sem limite definido no plano", full: false };
  return { text: `de ${formatInteger(limit)} no plano`, full: counted >= limit };
}

/** The school's (or company's) numbers on its Painel, each opening the page with the full data. Counts only. */
export function SchoolPainelBlocks({ summary: s, terms: t }: { summary: SchoolPainelSummary; terms: ClientTerms }) {
  const plan = planHint(s.members.counted, s.members.limit);
  return (
    <PainelSection id="numeros-da-escola" title={`Números da ${t.org}`}>
      <StatGrid columns={3}>
        {s.members.byKind.map((k) => (
          <PainelTile key={k.kind} href={k.href} linkText="Ver lista" label={`${k.label} ativos`} value={formatInteger(k.count)} icon={<UsersRound />} />
        ))}
        <StatCard label="Membros no plano" value={formatInteger(s.members.counted)} icon={<IdCard />} hint={
          <>
            {plan.text}
            {plan.full ? <Badge tone="danger" icon={<CircleAlert aria-hidden />}>Limite atingido</Badge> : null}
          </>
        } />
        <PainelTile href={s.activation.href} linkText="Ver estatísticas" label="Já ativaram o acesso" value={s.activation.rate === null ? "—" : formatPercent(s.activation.rate)} icon={<UserCheck />} hint={`${formatInteger(s.activation.activated)} de ${formatInteger(s.activation.active)} carteirinhas ativas`} />
        <PainelTile href={s.partners.href} linkText="Ver lojas" label="Lojas parceiras ativas" value={formatInteger(s.partners.active)} icon={<Handshake />} />
        <PainelTile href={s.uses.href} linkText="Ver estatísticas" label="Usos neste mês" value={formatInteger(s.uses.thisMonth)} icon={<Ticket />} hint="Descontos registrados nas lojas" />
        <PainelTile href={s.uses.href} linkText="Ver estatísticas" label="Economia neste mês" value={formatBrl(s.uses.savedThisMonthCents)} icon={<PiggyBank />} hint={`Quanto as pessoas da ${t.org} economizaram`} />
      </StatGrid>
    </PainelSection>
  );
}
