import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { choicesOf, MetricsTable, MetricVisibilityForm, metricsOverview, metricsStore, roleVisibility, statisticsActor } from "@/modules/statistics";
import { METRIC_ROLES, type MetricRole } from "@/shared/domain/metrics";
import { Alert } from "@/shared/ui/alert";
import { LinkTabs } from "@/shared/ui/link-tabs";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { saveMetricVisibilityAction } from "./actions";

export const metadata: Metadata = { title: "Métricas" };

const ROLE_LABEL: Record<MetricRole, string> = { network_admin: "Rede", school_admin: "Coordenação e RH", school_staff: "Secretaria", partner_owner: "Dono da loja" };
const BASE = "/admin/estatisticas/metricas";
const TABS = [{ id: "coleta", label: "O que é coletado", href: BASE }, ...METRIC_ROLES.map((id) => ({ id, label: ROLE_LABEL[id], href: `${BASE}?perfil=${id}` }))];

/** D174 — what is collected, and what each role may see of it. */
export default async function MetricsPage({ searchParams }: PageProps<"/admin/estatisticas/metricas">) {
  const actor = statisticsActor(await requireActor("admin"));
  const perfil = (await searchParams).perfil;
  const role = METRIC_ROLES.find((r) => r === perfil) ?? null;
  const [overview, visible] = await Promise.all([role ? null : metricsOverview(metricsStore, actor), role ? roleVisibility(metricsStore, actor, role) : null]);
  const denied = (overview && !overview.success) || (visible && !visible.success);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Métricas"
        description="Totais por dia, sem nenhum dado pessoal. Escolha também o que cada perfil pode ver."
        back={<BackLink href="/admin/estatisticas">Estatísticas</BackLink>}
      />
      <LinkTabs label="Métricas e perfis" tabs={TABS} active={role ?? "coleta"} />
      {denied ? <Alert tone="danger" title="Só o super admin vê esta tela" /> : null}
      {overview?.success ? (
        <>
          {overview.data.lastDay === null ? (
            <Alert tone="info" title="A primeira coleta ainda não rodou">Ela roda de madrugada. Amanhã os números aparecem aqui, com o histórico que já existe.</Alert>
          ) : null}
          <MetricsTable data={overview.data} />
        </>
      ) : null}
      {role && visible?.success ? (
        <>
          <Alert tone="info" title="Os gráficos deste perfil ainda não existem">A escolha já fica salva e vale quando eles chegarem. As Estatísticas de hoje não mudam.</Alert>
          <MetricVisibilityForm key={role} role={role} roleLabel={ROLE_LABEL[role]} choices={choicesOf(role)} visible={visible.data} action={saveMetricVisibilityAction} />
        </>
      ) : null}
    </div>
  );
}
