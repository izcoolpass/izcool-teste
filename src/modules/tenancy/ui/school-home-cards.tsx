import { BadgePercent, Clock, IdCard, ImageIcon, PencilLine, PiggyBank, Ticket, UserCheck, UsersRound } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { decimalStringToCents, formatBrl } from "@/shared/domain/money";
import { Badge } from "@/shared/ui/badge";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-title-md">{title}</h2>
      {children}
    </section>
  );
}

/** A stat tile that opens its queue. Something waiting is a warning badge (colour, icon and text), never only the number. */
function QueueCard({ href, label, count, icon }: { href: Route; label: string; count: number; icon: ReactNode }) {
  return (
    <Link href={href} className="block rounded-card text-foreground no-underline transition-shadow hover:shadow-md">
      <StatCard label={label} value={formatInteger(count)} icon={icon} hint={
        count > 0 ? (
          <>
            <Badge tone="warning" icon={<Clock aria-hidden />}>Esperando por você</Badge>
            Abrir a fila
          </>
        ) : (
          "Nada esperando. Abrir a fila"
        )
      } />
    </Link>
  );
}

/** "O que espera por você": the school's queues. `offersToReview` is null for the office, which does not approve offers. */
export function SchoolQueues({ photos, changeRequests, offersToReview, dependentRequests }: { photos: number; changeRequests: number; offersToReview: number | null; dependentRequests: number }) {
  return (
    <Section id="o-que-espera" title="O que espera por você">
      <StatGrid columns={offersToReview === null ? 3 : 4}>
        <QueueCard href="/instituicao/fotos" label="Fotos para aprovar" count={photos} icon={<ImageIcon aria-hidden />} />
        <QueueCard href="/instituicao/solicitacoes" label="Pedidos de correção" count={changeRequests} icon={<PencilLine aria-hidden />} />
        {offersToReview === null ? null : <QueueCard href="/instituicao/ofertas" label="Ofertas para aprovar" count={offersToReview} icon={<BadgePercent aria-hidden />} />}
        <QueueCard href="/instituicao/dependentes" label="Dependentes para aprovar" count={dependentRequests} icon={<UsersRound aria-hidden />} />
      </StatGrid>
    </Section>
  );
}

/** "Números da escola": cards and the last 30 days at the counter. Counts only. */
export function SchoolNumbers({ activeMembers, activated, uses30d, savings30d, terms: t }: { activeMembers: number; activated: number; uses30d: number; savings30d: string; terms: ClientTerms }) {
  const share = activeMembers > 0 ? `${formatPercent(activated / activeMembers)} das ativas` : "Nenhuma carteirinha ativa ainda";
  return (
    <Section id="numeros-da-escola" title={`Números da ${t.org}`}>
      <StatGrid columns={4}>
        <StatCard label="Carteirinhas ativas" value={formatInteger(activeMembers)} icon={<IdCard aria-hidden />} hint={t.kind === "school" ? "Alunos, funcionários e dependentes" : "Colaboradores e dependentes"} />
        <StatCard label="Já ativaram o acesso" value={formatInteger(activated)} icon={<UserCheck aria-hidden />} hint={share} />
        <StatCard label="Usos (30 dias)" value={formatInteger(uses30d)} icon={<Ticket aria-hidden />} hint="Descontos registrados nas lojas" />
        <StatCard label="Economia (30 dias)" value={formatBrl(decimalStringToCents(savings30d))} icon={<PiggyBank aria-hidden />} hint={`Quanto as pessoas da ${t.org} economizaram`} />
      </StatGrid>
    </Section>
  );
}
