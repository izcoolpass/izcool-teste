import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { dependentsEnabledOf, DependentsSwitch, slotRequestsEnabledOf, SlotRequestsSwitch } from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { SchoolEditForm, schoolEditStore } from "@/modules/tenancy";
import { CLIENT_KIND_LABEL } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { adminEditSchoolAction, setDependentsEnabledAction, setSlotRequestsEnabledAsPlatformAction } from "../../actions";

export const metadata: Metadata = { title: "Editar instituição" };

/** D133 — the platform admin corrects a school's data, with a reason that stays in the history. */
export default async function AdminEditSchoolPage({ params, searchParams }: PageProps<"/admin/instituicoes/[id]/editar">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const school = await schoolEditStore.view({ accountId: actor.accountId }, id.data);
  if (!school) notFound();
  const viewer = { accountId: actor.accountId };
  const [dependents, slotRequests, query] = await Promise.all([dependentsEnabledOf(viewer, school.id), slotRequestsEnabledOf(viewer, school.id), searchParams]);
  const doneHref = `/admin/instituicoes/${school.id}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={<BackLink href={doneHref}>{school.name}</BackLink>}
        eyebrow="Editar instituição"
        title={school.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge icon={null}>{CLIENT_KIND_LABEL[school.kind]}</Badge>
            <span>Edição de suporte. Logo, cor e modo de valor da economia ficam com a coordenação ou o RH da instituição.</span>
          </span>
        }
      />
      <SchoolEditForm
        school={school}
        action={adminEditSchoolAction}
        doneHref={doneHref}
        initialTab={typeof query.aba === "string" ? query.aba : undefined}
        dependents={
          <>
            <Card aria-labelledby="dependentes">
              <CardHeader
                id="dependentes"
                title="Dependentes"
                description={`Hoje estão ${dependents ? "liberados" : "desligados"}. Só a administração liga: cada vaga pode virar cobrança. A mudança fica no histórico, com o motivo.`}
              />
              <DependentsSwitch schoolId={school.id} enabled={dependents} action={setDependentsEnabledAction} />
            </Card>
            <Card aria-labelledby="pedidos-vaga">
              <CardHeader
                id="pedidos-vaga"
                title="Pedidos para liberar vaga"
                description="Com a opção ligada, o titular pode pedir uma vez por trava, 30 dias depois de uma remoção, que a vaga travada seja liberada antes do fim dos 6 meses. A coordenação ou o RH da instituição também pode ligar e desligar."
              />
              <div className="mt-4">
                <SlotRequestsSwitch schoolId={school.id} enabled={slotRequests} action={setSlotRequestsEnabledAsPlatformAction} />
              </div>
            </Card>
          </>
        }
      />
    </div>
  );
}
