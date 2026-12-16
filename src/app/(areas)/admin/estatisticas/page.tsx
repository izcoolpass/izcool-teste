import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import { adminPushStatistics, adminStatistics, BusinessBlock, ClientsBlock, HealthBlock, NpsBlock, PartnershipsBlock, PausesBlock, PushBlock, RankingBlock, UsageBlock, statisticsActor, statisticsDeps } from "@/modules/statistics";
import { ChipLinks, NETWORK_PERIODS, type NetworkPeriod } from "@/modules/tenancy";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { BackLink, PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Estatísticas" };

/** D141: aggregates of every client, or of one school, store or network. The period and the client live in the URL. */
export default async function StatisticsPage({ searchParams }: PageProps<"/admin/estatisticas">) {
  const actor = statisticsActor(await requireActor("admin"));
  const result = await adminStatistics(statisticsDeps(), actor, await searchParams);
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Estatísticas" />
        <Alert tone="danger" title={result.error.code === "NOT_FOUND" ? "Cliente não encontrado" : "Só o super admin vê esta tela"}>
          {result.error.message}
        </Alert>
        {result.error.code === "NOT_FOUND" ? <BackLink href="/admin/estatisticas">Ver todos os clientes</BackLink> : null}
      </div>
    );
  }
  const stats = result.data;
  const push = await adminPushStatistics(actor.accountId, stats.period, stats.scope);
  const scopeQuery = stats.scope ? `${stats.scope.kind}=${stats.scope.id}` : "";
  const href = (period: NetworkPeriod) => {
    const query = [period === "30d" ? "" : `periodo=${period}`, scopeQuery].filter(Boolean).join("&");
    return (query ? `/admin/estatisticas?${query}` : "/admin/estatisticas") as Route;
  };
  const chips = Object.entries(NETWORK_PERIODS).map(([key, p]) => ({ key, text: p.label, href: href(key as NetworkPeriod), current: stats.period === key }));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={stats.scopeName ?? "Estatísticas"}
        eyebrow={stats.scopeName ? "Estatísticas do cliente" : undefined}
        description={stats.scopeName ? undefined : "Todos os clientes, só números agregados."}
        back={stats.scope ? <BackLink href={"/admin/estatisticas" as Route}>Ver todos os clientes</BackLink> : undefined}
        actions={stats.scope ? undefined : <ButtonLink href="/admin/estatisticas/metricas" variant="secondary">Métricas e quem vê</ButtonLink>}
      />
      <ChipLinks label="Período das estatísticas" items={chips} />
      <ClientsBlock stats={stats} />
      <BusinessBlock business={stats.business} />
      <HealthBlock health={stats.health} />
      <UsageBlock stats={stats} />
      <RankingBlock stats={stats} />
      <NpsBlock rows={stats.nps} period={stats.period} own={false} />
      <PartnershipsBlock stats={stats} />
      <PausesBlock stats={stats} />
      <PushBlock push={push} period={stats.period} kind={stats.scope?.kind === "loja" ? "loja" : "admin"} />
    </div>
  );
}
