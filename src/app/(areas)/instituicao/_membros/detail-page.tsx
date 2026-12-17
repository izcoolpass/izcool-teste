import { Pencil } from "lucide-react";
import type { Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { HolderDependentsCard, listHolderDependents } from "@/modules/dependents";
import { GuardiansCard, memberGuardians } from "@/modules/guardianship";
import { requireActor } from "@/modules/identity";
import { editHistory, MemberEditHistoryCard, memberDetail, memberUsage, IncompleteDataTag, missingLinkData, MemberStatusBadge, MemberStatusDialog, MemberUsageCard, membershipActor, type MemberDetail } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { addGuardianAction, changeMemberStatusAction, resendGuardianAction, revokeGuardianAction } from "../actions";
import { MEMBERS_HREF, membersTitle } from "./copy";
import { day, Facts, PersonalDataCard } from "./detail-parts";
import { AccessBadge, PhotoBadge } from "./member-badges";

function linkRows(m: MemberDetail): ReadonlyArray<[string, ReactNode]> {
  return m.kind === "student"
    ? [["Número de matrícula", m.enrollmentCode], ["Curso", m.course], ["Turma", m.classGroup], ["Validade", m.validUntil ? day(m.validUntil) : "Enquanto a matrícula estiver ativa"]]
    : [["Cargo", m.jobTitle], ["Setor", m.department]];
}

/** US3.1 — one card holder of the viewer's school (another school's id is a 404, never a leak). */
export async function MemberDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const id = z.uuid().safeParse((await params).id);
  if (!schoolId || !id.success) notFound();
  const member = await memberDetail({ accountId: actor.accountId }, schoolId, null, id.data);
  if (!member) notFound();
  const { kind } = member;
  const viewer = { accountId: actor.accountId };
  const [history, guardians, usage, dependents] = await Promise.all([
    editHistory.forMember(viewer, member.id),
    // D134: only students have responsáveis (the card is not shown on an employee).
    kind === "student" ? memberGuardians(viewer, member.id) : Promise.resolve([]),
    memberUsage(viewer, schoolId, member.id),
    listHolderDependents(viewer, schoolId, member.id),
  ]);
  const t = clientTerms(actor.profile.clientKind);
  const justCreated = (await searchParams).criado === "1";

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={MEMBERS_HREF}>{membersTitle(t)}</BackLink>
      <PageHeader
        title={member.fullName}
        description={<span className="flex flex-wrap gap-2"><MemberStatusBadge status={member.status} /><PhotoBadge state={member.photo} /><AccessBadge activated={member.activated} /></span>}
        actions={
          <>
            <ButtonLink href={`${MEMBERS_HREF}/${member.id}/editar` as Route} variant="secondary"><Pencil aria-hidden />Editar</ButtonLink>
            <MemberStatusDialog memberId={member.id} memberName={member.fullName} kind={kind} status={member.status} action={changeMemberStatusAction} terms={t} />
          </>
        }
      />
      {justCreated ? (
        <Alert tone="success" title={`Cadastro criado: ${member.memberCode}`} action={<ButtonLink href="/instituicao/codigos" variant="secondary" size="sm">Gerar códigos de ativação</ButtonLink>}>
          O próximo passo é dar acesso: pelo código de ativação impresso ou pelo convite por e-mail.
        </Alert>
      ) : null}
      {member.previouslyErasedAt ? (
        <Alert tone="info" title={`Esta pessoa já foi membro da ${t.org}`}>
          Os dados do cadastro anterior foram apagados em {formatDate(member.previouslyErasedAt)}, pela regra de retenção. Este é um cadastro novo.
        </Alert>
      ) : null}
      <PersonalDataCard member={member} />
      <Card aria-labelledby="vinculo">
        <CardHeader id="vinculo" title={kind === "student" ? "Matrícula" : "Vínculo"} description={member.closedAt ? `Vínculo encerrado em ${formatDate(member.closedAt)}.` : undefined} />
        <div className="mt-4 flex flex-col gap-4">
          {!member.closedAt ? <IncompleteDataTag missing={missingLinkData(member)} /> : null}
          <Facts rows={linkRows(member)} />
        </div>
      </Card>
      {kind === "student" ? (
        <GuardiansCard memberId={member.id} memberName={member.fullName} guardians={guardians} addAction={addGuardianAction} removeAction={revokeGuardianAction} resendAction={resendGuardianAction} />
      ) : null}
      <MemberUsageCard usage={usage} />
      <HolderDependentsCard data={dependents} />
      <MemberEditHistoryCard entries={history} />
    </div>
  );
}
