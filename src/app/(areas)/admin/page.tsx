import { Building2, Camera, CircleCheck, Plus, ShieldAlert, Store, Ticket, Users } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { AuditChainCard, lastAuditChainStatus, securityReads, securitySummary } from "@/modules/security";
import { platformOverview, type PlatformOverview } from "@/modules/tenancy";
import { decimalStringToCents, formatBrl } from "@/shared/domain/money";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { log } from "@/shared/infrastructure/logger";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import { SecurityCards } from "./_filters/security-cards";
import { ResolveDialog } from "./seguranca/_components/resolve-dialog";
import { isSuperAdmin } from "./_filters/viewer";

export const metadata: Metadata = { title: "Visão geral" };

function Attention({ data }: { data: PlatformOverview }) {
  if (data.attention.length === 0 && data.criticalEvents24h === 0) {
    return (
      <Alert tone="success" title="Nada pede atenção agora">
        Nenhuma instituição com fotos paradas há mais de 48 h ou perto do limite de membros.
      </Alert>
    );
  }
  return (
    <Card aria-labelledby="atencao">
      <CardHeader id="atencao" title="Pede atenção" description="Fotos esperando há mais de 48 h e instituições perto do limite do plano." />
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {data.criticalEvents24h > 0 ? (
          <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-body-md">
            <span className="flex items-center gap-2 text-denied">
              <ShieldAlert aria-hidden className="size-4" />
              {formatInteger(data.criticalEvents24h)} alerta(s) crítico(s) de segurança nas últimas 24 h
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <Link href={"/admin/seguranca?severity=critical&period=24h" as Route} className="font-semibold text-brand-text">
                Ver alertas
              </Link>
              <ResolveDialog
                scope="critical"
                triggerLabel="Marcar como verificados"
                title="Marcar os alertas críticos como verificados"
                description="Use quando a equipe já olhou e está tudo certo. Eles saem desta lista; se o problema voltar, aparece um alerta novo."
              />
            </span>
          </li>
        ) : null}
        {data.attention.map((a) => (
          <li key={a.schoolId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-body-md">
            <Link href={`/admin/instituicoes/${a.schoolId}` as Route} className="font-semibold text-brand-text">
              {a.name}
            </Link>
            <span className="text-muted-foreground">
              {a.stalePhotos > 0 ? `${formatInteger(a.stalePhotos)} foto(s) paradas há +48 h` : null}
              {a.stalePhotos > 0 && a.members >= a.memberLimit * 0.9 ? " · " : null}
              {a.members >= a.memberLimit * 0.9 ? `${formatInteger(a.members)} de ${formatInteger(a.memberLimit)} membros` : null}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Stitch 1 — the whole platform at a glance, one aggregate query. */
export default async function AdminOverviewPage() {
  const actor = await requireActor("admin");
  // The security cards are extra: if their query fails the overview still renders without them.
  const [data, summary, chain] = await Promise.all([
    platformOverview({ accountId: actor.accountId }),
    securitySummary(securityReads, { accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) }).catch((error: unknown) => {
      log.error("security summary unavailable", {}, error);
      return null;
    }),
    lastAuditChainStatus({ accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) }).catch((error: unknown) => {
      log.error("audit chain check unavailable", {}, error);
      return null;
    }),
  ]);
  const activation = data.members.active > 0 ? data.members.activated / data.members.active : 0;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Visão geral"
        description="A plataforma inteira, nos últimos 30 dias."
        actions={
          <ButtonLink href="/admin/instituicoes/nova">
            <Plus aria-hidden />
            Cadastrar instituição
          </ButtonLink>
        }
      />
      <Attention data={data} />
      {summary?.success ? <SecurityCards summary={summary.data} /> : null}
      {chain?.success ? <AuditChainCard status={chain.data} /> : chain === null ? <AuditChainCard status={null} /> : null}
      <StatGrid columns={3}>
        <StatCard label="Instituições" value={formatInteger(data.schools.total)} icon={<Building2 />} hint={`${formatInteger(data.schools.active)} ativas · ${formatInteger(data.schools.trial)} em teste`} />
        <StatCard label="Membros ativos" value={formatInteger(data.members.active)} icon={<Users />} hint={`${formatPercent(activation)} já ativaram a conta`} />
        <StatCard label="Lojas ativas" value={formatInteger(data.partnersActive)} icon={<Store />} />
        <StatCard label="Validações (30 dias)" value={formatInteger(data.redemptions30d)} icon={<Ticket />} hint="Descontos aplicados no balcão" />
        <StatCard label="Economia gerada (30 dias)" value={formatBrl(decimalStringToCents(data.savings30d))} icon={<CircleCheck />} />
        <StatCard label="Fotos na fila" value={formatInteger(data.photosPending)} icon={<Camera />} hint="Aguardando a moderação das instituições" />
      </StatGrid>
    </div>
  );
}
