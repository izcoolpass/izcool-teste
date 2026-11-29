import type { Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { MemberEditForm, memberDetail, memberEditValues, membershipActor, type RegistrableKind } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { editMemberAction } from "../actions";
import { memberArea } from "./copy";

/** D128 — edit a member of the viewer's school. Name, CPF, birth date and e-mail lock once the person has an account. */
export async function EditMemberPage({ kind, params }: { kind: RegistrableKind; params: Promise<{ id: string }> }) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const id = z.uuid().safeParse((await params).id);
  if (!schoolId || !id.success) notFound();
  const member = await memberDetail({ accountId: actor.accountId }, schoolId, kind, id.data);
  if (!member) notFound();
  const t = clientTerms(actor.profile.clientKind);
  const copy = memberArea(kind, t);
  const doneHref = `${copy.base}/${member.id}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={doneHref}>{member.fullName}</BackLink>
      <PageHeader title={`Editar ${copy.singular}`} description="Só o que mudou é salvo. Cada alteração fica no histórico do cadastro, com o seu nome." />
      <MemberEditForm kind={kind} values={memberEditValues(member)} identityLocked={member.activated} admin={false} action={editMemberAction} doneHref={doneHref} terms={t} />
    </div>
  );
}
