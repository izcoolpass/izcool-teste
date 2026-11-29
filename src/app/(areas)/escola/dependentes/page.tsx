import type { Metadata } from "next";
import { dependentsStaffActor, listApprovedDependents, listPendingDependents, SchoolDependents } from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { clientTerms } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { PageHeader } from "@/shared/ui/navigation";
import { decideDependentAction, removeDependentAsStaffAction } from "./actions";

export const metadata: Metadata = { title: "Dependentes" };

/** D144 — requests for dependents (oldest first) and the approved ones. Coordination (RH) and secretaria. */
export default async function SchoolDependentsPage() {
  const actor = await requireActor("escola");
  const { schoolId } = dependentsStaffActor(actor);
  const kind = actor.profile.clientKind ?? "school";
  const t = clientTerms(kind);
  const viewer = { accountId: actor.accountId };
  const [pending, approved] = schoolId ? await Promise.all([listPendingDependents(viewer, schoolId), listApprovedDependents(viewer, schoolId)]) : [[], []];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dependentes"
        actions={pending.length > 0 ? <Badge tone="warning">{pending.length === 1 ? "1 pedido aguardando" : `${pending.length} pedidos aguardando`}</Badge> : undefined}
        description={`Familiares que ${t.students} e ${t.employees} pedem para incluir. Ao aprovar, a vaga trava por 6 meses. Quem tem 18 anos ou mais recebe um convite por e-mail.`}
      />
      <SchoolDependents pending={pending} approved={approved} kind={kind} decide={decideDependentAction} remove={removeDependentAsStaffAction} />
    </div>
  );
}
