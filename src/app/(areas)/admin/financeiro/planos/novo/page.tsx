import type { Metadata } from "next";
import { PlanForm } from "@/modules/billing";
import { requireActor } from "@/modules/identity";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createPlanAction } from "../actions";

export const metadata: Metadata = { title: "Novo plano" };

export default async function NewPlanPage() {
  await requireActor("admin");
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/financeiro/planos">Planos e valores</BackLink>
      <PageHeader title="Novo plano" description="O identificador é escolhido agora e não muda depois." />
      <PlanForm
        mode="create"
        action={createPlanAction}
        defaults={{ id: "", name: "", monthlyPrice: "", maxMembers: "", description: "", bullets: "", isPublic: false, sortOrder: "10" }}
      />
    </div>
  );
}
