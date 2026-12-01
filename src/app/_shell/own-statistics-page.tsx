import type { Route } from "next";
import { requireActor } from "@/modules/identity";
import { CardsBlock, CustomersBlock, DependentsBlock, NpsBlock, OwnRankingBlock, ownPushStatistics, ownStatistics, ownStatisticsActor, PushBlock, ReportForm, reportMonthOptions, RhythmBlock, statisticsDeps, UsageBlock } from "@/modules/statistics";
import { ChipLinks, NETWORK_PERIODS, type NetworkPeriod } from "@/modules/tenancy";
import { Alert } from "@/shared/ui/alert";
import { PageHeader } from "@/shared/ui/navigation";

/** A school's or a store's own statistics. The client is the session profile; only the period comes from the URL. */
export async function OwnStatisticsPage({ area, path, searchParams }: { area: "escola" | "parceiro"; path: Route; searchParams: Record<string, unknown> }) {
  const actor = ownStatisticsActor(await requireActor(area));
  const result = await ownStatistics(statisticsDeps(), actor, searchParams);
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Estatísticas" />
        <Alert tone="danger" title="Este perfil não tem estatísticas">
          Entre com o perfil da coordenação, do RH ou do dono da loja para ver os números.
        </Alert>
      </div>
    );
  }
  const stats = result.data;
  const push = await ownPushStatistics(actor.accountId, stats.period, stats.scope);
  const href = (period: NetworkPeriod) => (period === "30d" ? path : (`${path}?periodo=${period}` as Route));
  const chips = Object.entries(NETWORK_PERIODS).map(([key, p]) => ({ key, text: p.label, href: href(key as NetworkPeriod), current: stats.period === key }));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Estatísticas" description={`${stats.scopeName} · só números somados, sem dados pessoais de ninguém.`} />
      <ChipLinks label="Período das estatísticas" items={chips} />
      <ReportForm action={`${path}/relatorio`} months={reportMonthOptions(new Date())} />
      {stats.cards ? <CardsBlock cards={stats.cards} /> : null}
      <UsageBlock stats={stats} />
      <CustomersBlock stats={stats} />
      <DependentsBlock stats={stats} />
      <OwnRankingBlock stats={stats} />
      <RhythmBlock stats={stats} />
      <NpsBlock rows={stats.nps} period={stats.period} own={stats.scope.kind === "loja"} />
      {push ? <PushBlock push={push} period={stats.period} kind={stats.scope.kind === "loja" ? "loja" : "escola"} /> : null}
    </div>
  );
}
