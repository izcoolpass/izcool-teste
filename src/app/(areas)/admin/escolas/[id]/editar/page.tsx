import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { SchoolEditForm, schoolEditStore } from "@/modules/tenancy";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { adminEditSchoolAction } from "../../actions";

export const metadata: Metadata = { title: "Editar instituição" };

/** D133 — the platform admin corrects a school's data, with a reason that stays in the history. */
export default async function AdminEditSchoolPage({ params }: PageProps<"/admin/escolas/[id]/editar">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const school = await schoolEditStore.view({ accountId: actor.accountId }, id.data);
  if (!school) notFound();
  const doneHref = `/admin/escolas/${school.id}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={doneHref}>{school.name}</BackLink>
      <PageHeader title="Editar instituição" description="Edição de suporte. O logo, a cor e o modo de valor da economia ficam com a coordenação ou o RH da instituição." />
      <SchoolEditForm school={school} action={adminEditSchoolAction} doneHref={doneHref} />
    </div>
  );
}
