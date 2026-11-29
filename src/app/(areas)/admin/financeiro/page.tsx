import { Building2, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { billingActor, billingDeps, financeSummary, theoreticalRevenue, type FinanceRow } from "@/modules/billing";
import { requireActor } from "@/modules/identity";
import { formatBrl } from "@/shared/domain/money";
import { Alert } from "@/shared/ui/alert";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { StatCard, StatGrid } from "@/shared/ui/stats";

export const metadata: Metadata = { title: "Financeiro" };

const COLUMNS: Column<FinanceRow>[] = [
  { key: "plan", header: "Plano", cell: (r) => <span className="font-semibold">{r.name}</span> },
  { key: "price", header: "Valor de tabela", align: "right", cell: (r) => formatBrl(r.priceCents) },
  { key: "schools", header: "Instituições", align: "right", cell: (r) => formatInteger(r.schools) },
  { key: "active", header: "Instituições ativas", align: "right", cell: (r) => formatInteger(r.activeSchools) },
  { key: "members", header: "Membros ativos", align: "right", cell: (r) => formatInteger(r.activeMembers) },
  { key: "revenue", header: "Estimativa mensal", align: "right", cell: (r) => formatBrl(r.priceCents * r.activeSchools) },
];

/** D132: price list times active schools. There is no billing yet (D73): this is an estimate, not revenue. */
export default async function FinancePage() {
  const actor = billingActor(await requireActor("admin"));
  const result = await financeSummary(billingDeps(), actor);
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Financeiro" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const rows = result.data;
  const schools = rows.reduce((sum, r) => sum + r.activeSchools, 0);
  const members = rows.reduce((sum, r) => sum + r.activeMembers, 0);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Financeiro" description="Planos das instituições e quanto a tabela de preços representa por mês." />
      <Alert tone="info" title="Estimativa pelo preço de tabela, sem cobrança ativa">
        O valor soma o preço mensal do plano de cada instituição ativa. Instituições em teste ou suspensas não entram. Nenhuma cobrança é feita pela plataforma.
      </Alert>
      <StatGrid columns={3}>
        <StatCard label="Estimativa mensal" value={formatBrl(theoreticalRevenue(rows))} icon={<Wallet />} hint="preço de tabela" />
        <StatCard label="Instituições ativas" value={formatInteger(schools)} icon={<Building2 />} />
        <StatCard label="Membros ativos" value={formatInteger(members)} icon={<Users />} hint="em todas as instituições" />
      </StatGrid>
      <DataTable
        caption="Instituições e membros por plano"
        columns={COLUMNS}
        rows={rows}
        rowKey={(r) => r.planId}
        cardTitle={(r) => r.name}
        empty={<EmptyState icon={<Wallet />} title="Nenhum plano cadastrado" reason="Crie planos em Planos e valores." />}
      />
    </div>
  );
}
