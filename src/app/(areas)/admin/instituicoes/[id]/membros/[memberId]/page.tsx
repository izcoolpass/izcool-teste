import { Pencil } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { editHistory, memberDetail, MemberEditHistoryCard, MemberStatusBadge } from "@/modules/membership";
import { formatBrPhone } from "@/shared/domain/phone";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Cadastro" };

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

/** D128 — one member of any school, for the platform admin: the facts (CPF masked) and the edit history. */
export default async function AdminMemberPage({ params }: PageProps<"/admin/instituicoes/[id]/membros/[memberId]">) {
  const actor = await requireActor("admin");
  const ids = z.object({ id: z.uuid(), memberId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const member = await memberDetail({ accountId: actor.accountId }, ids.data.id, null, ids.data.memberId);
  if (!member) notFound();
  const history = await editHistory.forMember({ accountId: actor.accountId }, member.id);
  const school = `/admin/instituicoes/${ids.data.id}`;
  const student = member.kind === "student";

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={`${school}?aba=contas` as Route}>Instituição</BackLink>
      <PageHeader
        title={member.fullName}
        description={
          <span className="flex flex-wrap gap-2">
            <MemberStatusBadge status={member.status} />
            {member.activated ? <Badge tone="success">Conta ativa</Badge> : <Badge tone="neutral">Sem conta</Badge>}
          </span>
        }
        actions={
          <ButtonLink href={`${school}/membros/${member.id}/editar` as Route}>
            <Pencil aria-hidden />
            Editar
          </ButtonLink>
        }
      />
      <Card aria-labelledby="pessoais">
        <CardHeader id="pessoais" title="Dados pessoais" />
        <div className="mt-4">
          <Facts
            rows={[
              ["Tipo", student ? "Aluno" : "Funcionário"],
              ["Código da carteirinha", member.memberCode],
              ["CPF", <span key="cpf" className="tabular">{member.cpfMasked}</span>],
              ["Data de nascimento", day(member.birthDate)],
              ["E-mail", member.loginEmailMasked ?? member.email],
              ["Celular", member.phone ? formatBrPhone(member.phone) : null],
              ["Cadastrado em", formatDate(member.createdAt)],
            ]}
          />
        </div>
      </Card>
      <Card aria-labelledby="vinculo">
        <CardHeader id="vinculo" title={student ? "Matrícula" : "Vínculo"} />
        <div className="mt-4">
          <Facts
            rows={
              student
                ? [["Número de matrícula", member.enrollmentCode], ["Curso", member.course], ["Turma", member.classGroup], ["Validade", member.validUntil ? day(member.validUntil) : "Enquanto a matrícula estiver ativa"]]
                : [["Cargo", member.jobTitle], ["Setor", member.department]]
            }
          />
        </div>
      </Card>
      <MemberEditHistoryCard entries={history} />
    </div>
  );
}
