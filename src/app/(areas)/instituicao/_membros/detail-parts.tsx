import type { ReactNode } from "react";
import { CpfReveal, EmailReveal, type MemberDetail } from "@/modules/membership";
import { formatBrPhone } from "@/shared/domain/phone";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { revealCpfAction, revealEmailAction } from "../actions";

/** Dates stored as "aaaa-mm-dd" are calendar days: formatted as-is, never shifted by a time zone. */
export const day = (iso: string) => iso.split("-").reverse().join("/");

export function Facts({ rows }: { rows: ReadonlyArray<[string, ReactNode]> }) {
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

/** "Dados pessoais" of any card (student, employee or dependent): the CPF is masked until an audited reveal. */
export function PersonalDataCard({ member }: { member: Pick<MemberDetail, "id" | "memberCode" | "cpfMasked" | "birthDate" | "email" | "loginEmailMasked" | "phone" | "createdAt"> }) {
  return (
    <Card aria-labelledby="pessoais">
      <CardHeader id="pessoais" title="Dados pessoais" />
      <div className="mt-4">
        <Facts
          rows={[
            ["Código da carteirinha", member.memberCode],
            ["CPF", <CpfReveal key="cpf" id={member.id} masked={member.cpfMasked} action={revealCpfAction} />],
            ["Data de nascimento", day(member.birthDate)],
            member.loginEmailMasked
              ? ["E-mail (login da pessoa)", <EmailReveal key="email" id={member.id} masked={member.loginEmailMasked} action={revealEmailAction} />]
              : ["E-mail", member.email],
            ["Celular", member.phone ? formatBrPhone(member.phone) : null],
            ["Cadastrado em", formatDate(member.createdAt)],
          ]}
        />
      </div>
    </Card>
  );
}
