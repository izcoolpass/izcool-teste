import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { billingActor, billingDeps, bulletsToText, getPlan, PlanForm, priceInputValue } from "@/modules/billing";
import { requireActor } from "@/modules/identity";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { updatePlanAction } from "../actions";

export const metadata: Metadata = { title: "Editar plano" };

export default async function EditPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = billingActor(await requireActor("admin"));
  const { id } = await params;
  const result = await getPlan(billingDeps(), actor, id);
  if (!result.success) notFound();
  const plan = result.data;
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/financeiro/planos">Planos e valores</BackLink>
      <PageHeader title={plan.name} description={`Identificador: ${plan.id} · ${plan.schools} instituição(ões) neste plano.`} />
      <PlanForm
        mode="edit"
        action={updatePlanAction.bind(null, plan.id)}
        successMessage="Plano salvo."
        defaults={{
          id: plan.id,
          name: plan.name,
          monthlyPrice: priceInputValue(plan.monthlyPriceCents),
          maxMembers: String(plan.maxMembers),
          description: plan.description ?? "",
          bullets: bulletsToText(plan.bullets),
          isPublic: plan.isPublic,
          sortOrder: String(plan.sortOrder),
        }}
      />
    </div>
  );
}
