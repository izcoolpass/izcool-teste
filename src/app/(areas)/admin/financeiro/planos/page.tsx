import { CircleCheck, EyeOff, Plus } from "lucide-react";
import type { Metadata, Route } from "next";
import { billingActor, billingDeps, listPlans, platformPrices, priceInputValue, PricesForm, type PlanRecord } from "@/modules/billing";
import { requireActor } from "@/modules/identity";
import { formatBrl } from "@/shared/domain/money";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { savePricesAction } from "./actions";

export const metadata: Metadata = { title: "Planos e valores" };

const COLUMNS: Column<PlanRecord>[] = [
  { key: "name", header: "Plano", cell: (p) => <span className="font-semibold">{p.name}</span> },
  { key: "price", header: "Valor mensal", align: "right", cell: (p) => formatBrl(p.monthlyPriceCents) },
  { key: "limit", header: "Limite de membros", align: "right", cell: (p) => formatInteger(p.maxMembers) },
  { key: "schools", header: "Instituições", align: "right", cell: (p) => formatInteger(p.schools) },
  {
    key: "public",
    header: "No site",
    cell: (p) =>
      p.isPublic ? (
        <Badge tone="success" icon={<CircleCheck />}>
          Sim
        </Badge>
      ) : (
        <Badge tone="neutral" icon={<EyeOff />}>
          Não
        </Badge>
      ),
  },
  { key: "order", header: "Ordem", align: "right", cell: (p) => formatInteger(p.sortOrder) },
];

/** D132: plans and platform prices, configured by the super admin. No charging happens here. */
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ criado?: string }> }) {
  const actor = billingActor(await requireActor("admin"));
  const [plans, prices, query] = await Promise.all([listPlans(billingDeps(), actor), platformPrices(billingDeps(), actor), searchParams]);
  const failure = !plans.success ? plans : !prices.success ? prices : null;
  if (failure || !plans.success || !prices.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Planos e valores" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {failure && !failure.success ? failure.error.message : "Sem acesso."}
        </Alert>
      </div>
    );
  }
  const p = prices.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Planos e valores"
        description="Os planos que as instituições contratam e os valores da plataforma. Aqui só se configura; ainda não há cobrança."
        actions={
          <ButtonLink href={"/admin/financeiro/planos/novo" as Route}>
            <Plus aria-hidden />
            Novo plano
          </ButtonLink>
        }
      />
      {query.criado ? <Alert tone="success" title="Plano criado" /> : null}
      <Alert tone="info" title="Mudar um plano não muda as instituições que já existem">
        Cada instituição guarda o limite de membros que recebeu quando foi cadastrada. O valor e o limite novos valem para as próximas instituições.
      </Alert>
      <DataTable
        caption="Planos"
        columns={COLUMNS}
        rows={plans.data}
        rowKey={(r) => r.id}
        cardTitle={(r) => r.name}
        actions={(r) => (
          <ButtonLink href={`/admin/financeiro/planos/${r.id}` as Route} variant="secondary">
            Editar<span className="sr-only"> {r.name}</span>
          </ButtonLink>
        )}
        empty={<EmptyState title="Nenhum plano cadastrado" reason="Crie o primeiro plano para cadastrar instituições." />}
      />
      <PricesForm
        action={savePricesAction}
        defaults={{
          showPublicPrices: p.showPublicPrices,
          dependentPackPrice: p.dependentPackPriceCents === null ? "" : priceInputValue(p.dependentPackPriceCents),
          freeDependents: String(p.freeDependents),
          packSize: String(p.packSize),
        }}
      />
    </div>
  );
}
