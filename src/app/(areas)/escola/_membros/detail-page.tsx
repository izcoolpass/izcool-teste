import { Pencil } from "lucide-react";
import type { Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { GuardiansCard, memberGuardians } from "@/modules/guardianship";
import { requireActor } from "@/modules/identity";
import { CpfReveal, editHistory, MemberEditHistoryCard, memberDetail, MemberStatusBadge, MemberStatusDialog, membershipActor, type MemberDetail, type RegistrableKind } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { formatBrPhone } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { addGuardianAction, changeMemberStatusAction, resendGuardianAction, revealCpfAction, revokeGuardianAction } from "../actions";
import { memberArea } from "./copy";
import { AccessBadge, PhotoBadge } from "./member-badges";

/** Dates stored as "aaaa-mm-dd" are calendar days: formatted as-is, never shifted by a time zone. */
const day = (iso: string) => iso.split("-").reverse().join("/");

function Facts({ rows }: { rows: ReadonlyArray<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-3 text-body-md sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-semibold">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function linkRows(m: MemberDetail): ReadonlyArray<[string, ReactNode]> {
  return m.kind === "student"
    ? [["Número de matrícula", m.enrollmentCode], ["Curso", m.course], ["Turma", m.classGroup], ["Validade", m.validUntil ? day(m.validUntil) : "Enquanto a matrícula estiver ativa"]]
    : [["Cargo", m.jobTitle], ["Setor", m.department]];
}

/** US3.1 — one card holder of the viewer's school (another school's id is a 404, never a leak). */
export async function MemberDetailPage({ kind, params, searchParams }: {
  kind: RegistrableKind;
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const id = z.uuid().safeParse((await params).id);
  if (!schoolId || !id.success) notFound();
  const member = await memberDetail({ accountId: actor.accountId }, schoolId, kind, id.data);
  if (!member) notFound();
  const [history, guardians] = await Promise.all([
    editHistory.forMember({ accountId: actor.accountId }, member.id),
    // D134: only students have responsáveis (the card is not shown on an employee).
    kind === "student" ? memberGuardians({ accountId: actor.accountId }, member.id) : Promise.resolve([]),
  ]);
  const t = clientTerms(actor.profile.clientKind);
  const copy = memberArea(kind, t);
  const justCreated = (await searchParams).criado === "1";

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={copy.base}>{copy.title}</BackLink>
      <PageHeader
        title={member.fullName}
        description={<span className="flex flex-wrap gap-2"><MemberStatusBadge status={member.status} /><PhotoBadge state={member.photo} /><AccessBadge activated={member.activated} /></span>}
        actions={
          <>
            <ButtonLink href={`${copy.base}/${member.id}/editar` as Route} variant="secondary"><Pencil aria-hidden />Editar</ButtonLink>
            <MemberStatusDialog memberId={member.id} memberName={member.fullName} kind={kind} status={member.status} action={changeMemberStatusAction} terms={t} />
          </>
        }
      />
      {justCreated ? (
        <Alert tone="success" title={`Cadastro criado: ${member.memberCode}`} action={<ButtonLink href="/escola/codigos" variant="secondary" size="sm">Gerar códigos de ativação</ButtonLink>}>
          O próximo passo é dar acesso: pelo código de ativação impresso ou pelo convite por e-mail.
        </Alert>
      ) : null}
      {member.previouslyErasedAt ? (
        <Alert tone="info" title={`Esta pessoa já foi membro da ${t.org}`}>
          Os dados do cadastro anterior foram apagados em {formatDate(member.previouslyErasedAt)}, pela regra de retenção. Este é um cadastro novo.
        </Alert>
      ) : null}
      <Card aria-labelledby="pessoais">
        <CardHeader id="pessoais" title="Dados pessoais" />
        <div className="mt-4">
          <Facts
            rows={[
              ["Código da carteirinha", member.memberCode],
              ["CPF", <CpfReveal key="cpf" id={member.id} masked={member.cpfMasked} action={revealCpfAction} />],
              ["Data de nascimento", day(member.birthDate)],
              ["E-mail", member.email],
              ["Celular", member.phone ? formatBrPhone(member.phone) : null],
              ["Cadastrado em", formatDate(member.createdAt)],
            ]}
          />
        </div>
      </Card>
      <Card aria-labelledby="vinculo">
        <CardHeader id="vinculo" title={kind === "student" ? "Matrícula" : "Vínculo"} description={member.closedAt ? `Vínculo encerrado em ${formatDate(member.closedAt)}.` : undefined} />
        <div className="mt-4">
          <Facts rows={linkRows(member)} />
        </div>
      </Card>
      {kind === "student" ? (
        <GuardiansCard memberId={member.id} memberName={member.fullName} guardians={guardians} addAction={addGuardianAction} removeAction={revokeGuardianAction} resendAction={resendGuardianAction} />
      ) : null}
      <MemberEditHistoryCard entries={history} />
    </div>
  );
}
