import { Ban } from "lucide-react";
import type { Metadata } from "next";
import { holderActor, listOwnDependents, listOwnSlotReleases, OwnDependents } from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { clientTerms } from "@/shared/domain/client-terms";
import { EmptyState } from "@/shared/ui/feedback";
import { PageHeader } from "@/shared/ui/navigation";
import { removeOwnDependentAction, requestDependentAction, requestSlotReleaseAction } from "./actions";

export const metadata: Metadata = { title: "Dependentes" };

/** D144 — the holder asks for dependents and follows the answer. Guardians, dependents and staff get the refusal. */
export default async function DependentsPage() {
  const actor = await requireActor("membro");
  const holder = holderActor(actor);
  const [view, releases] = await Promise.all([listOwnDependents(holder), listOwnSlotReleases(holder)]);
  const t = clientTerms(view?.clientKind ?? actor.profile.clientKind);
  const holders = t.student === t.employee ? t.student : `${t.student} ou de ${t.employee}`;
  const description = `Inclua familiares na sua carteirinha. A ${t.staff} confere cada pedido antes de liberar.`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dependentes" description={description} />
      {!view ? (
        <EmptyState icon={<Ban />} title="Disponível só para o titular" reason={`Só quem tem a própria carteirinha de ${holders} pede dependentes. Troque de perfil para continuar.`} />
      ) : (
        <OwnDependents view={view} releases={releases} request={requestDependentAction} remove={removeOwnDependentAction} requestRelease={requestSlotReleaseAction} />
      )}
    </div>
  );
}
