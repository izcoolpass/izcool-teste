import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { memberDetail, MemberEditForm, memberEditValues } from "@/modules/membership";
import { Alert } from "@/shared/ui/alert";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { adminEditMemberAction } from "../../../../actions";

export const metadata: Metadata = { title: "Editar cadastro" };

/** D128 — the platform admin may change anything, name, CPF and birth date included, with a reason that stays in the history. */
export default async function AdminEditMemberPage({ params }: PageProps<"/admin/instituicoes/[id]/membros/[memberId]/editar">) {
  const actor = await requireActor("admin");
  const ids = z.object({ id: z.uuid(), memberId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const member = await memberDetail({ accountId: actor.accountId }, ids.data.id, null, ids.data.memberId);
  if (!member) notFound();
  const doneHref = `/admin/instituicoes/${ids.data.id}/membros/${member.id}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={doneHref}>{member.fullName}</BackLink>
      <PageHeader title="Editar cadastro" description="Edição de suporte: vale para qualquer dado, mesmo depois da ativação da conta." />
      {member.activated ? (
        <Alert tone="warning" title="A pessoa já ativou a conta">
          Mudar nome, CPF ou data de nascimento aqui ignora o pedido de correção dela. O motivo e o seu nome ficam no histórico.
        </Alert>
      ) : null}
      <MemberEditForm kind={member.kind} values={memberEditValues(member)} identityLocked={false} admin action={adminEditMemberAction} doneHref={doneHref} hidden={{ schoolId: ids.data.id }} />
    </div>
  );
}
