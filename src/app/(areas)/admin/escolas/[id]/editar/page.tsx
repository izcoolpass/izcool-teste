import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { dependentsEnabledOf, DependentsSwitch } from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { SchoolEditForm, schoolEditStore } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { adminEditSchoolAction, setDependentsEnabledAction } from "../../actions";

export const metadata: Metadata = { title: "Editar instituição" };

/** D133 — the platform admin corrects a school's data, with a reason that stays in the history. */
export default async function AdminEditSchoolPage({ params }: PageProps<"/admin/escolas/[id]/editar">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const school = await schoolEditStore.view({ accountId: actor.accountId }, id.data);
  if (!school) notFound();
  const dependents = await dependentsEnabledOf({ accountId: actor.accountId }, school.id);
  const doneHref = `/admin/escolas/${school.id}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={doneHref}>{school.name}</BackLink>
      <PageHeader title="Editar instituição" description="Edição de suporte. O logo, a cor e o modo de valor da economia ficam com a coordenação ou o RH da instituição." />
      <SchoolEditForm school={school} action={adminEditSchoolAction} doneHref={doneHref} />
      <Card aria-labelledby="dependentes">
        <CardHeader
          id="dependentes"
          title="Dependentes"
          description={`Hoje estão ${dependents ? "liberados" : "desligados"}. Só a administração liga: cada vaga pode virar cobrança. A mudança fica no histórico, com o motivo.`}
        />
        <DependentsSwitch schoolId={school.id} enabled={dependents} action={setDependentsEnabledAction} />
      </Card>
    </div>
  );
}
