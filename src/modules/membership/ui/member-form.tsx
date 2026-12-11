"use client";

import { Briefcase, GraduationCap, UserRound } from "lucide-react";
import type { Route } from "next";
import { useActionState, useTransition, type ReactNode } from "react";
import { Form } from "react-aria-components";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { TextField } from "@/shared/ui/text-field";
import type { RegistrableKind } from "../domain/member";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function Section({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-5 flex items-start gap-3">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-soft-foreground [&_svg]:size-5">
          {icon}
        </span>
        <CardHeader title={title} description={description} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

/** US3.1 / US3.2 (Stitch 11): one card holder. The server re-validates every field. */
export function MemberForm({ kind, terms: t, action, cancelHref, suggestedValidity }: { kind: RegistrableKind; terms: ClientTerms; action: Action; /** The list the "Cancelar" button goes back to. */ cancelHref: Route; /** dd/mm/aaaa: the end of the school year, pre-filled for a student. */ suggestedValidity?: string }) {
  const [state, submit, pending] = useActionState(action, null);
  // keepFormSubmit: a refused submit (e.g. a wrong CPF) keeps everything typed.
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);
  const student = kind === "student";

  return (
    <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-6">
      <input type="hidden" name="kind" value={kind} />
      <FormError state={state} title={`Não foi possível cadastrar o ${student ? t.student : t.employee}`} />
      <Section icon={<UserRound />} title="Dados pessoais" description="Nome e CPF aparecem na carteirinha; o CPF fica sempre mascarado.">
        <TextField name="fullName" label="Nome completo" className="sm:col-span-2" autoComplete="off" errors={err("fullName")} />
        <MaskedField mask="cpf" name="cpf" label="CPF" autoComplete="off" errors={err("cpf")} />
        <MaskedField mask="date" name="birthDate" label="Data de nascimento" placeholder="dd/mm/aaaa" autoComplete="off" errors={err("birthDate")} />
        <TextField name="email" type="email" label="E-mail" optional autoComplete="off" spellCheck="false" description="Usado para o convite de acesso." errors={err("email")} />
        <MaskedField mask="phone" name="phone" label="Celular" optional autoComplete="off" errors={err("phone")} />
      </Section>

      {student ? (
        <Section icon={<GraduationCap />} title="Matrícula" description={`A validade é obrigatória: a carteirinha deixa de valer nessa data e a ${t.org} renova quando a matrícula for renovada. O resto é opcional.`}>
          <TextField name="enrollmentCode" label="Número de matrícula" optional errors={err("enrollmentCode")} />
          <MaskedField mask="date" name="validUntil" label="Validade da carteirinha" placeholder="dd/mm/aaaa" defaultValue={suggestedValidity ?? ""} description="Sugerimos o fim do ano letivo (31/12)." errors={err("validUntil")} />
          <TextField name="course" label="Curso" optional errors={err("course")} />
          <TextField name="classGroup" label="Turma" optional errors={err("classGroup")} />
        </Section>
      ) : (
        <Section icon={<Briefcase />} title="Vínculo" description={`O ${t.employee} não tem validade: o vínculo termina quando ele é desligado.`}>
          <TextField name="jobTitle" label="Cargo" optional errors={err("jobTitle")} />
          <TextField name="department" label="Setor" optional errors={err("department")} />
        </Section>
      )}

      <Alert tone="info" title="O código da carteirinha é gerado automaticamente">
        {student
          ? `O ${t.student} entra no limite de membros do plano assim que é cadastrado como ativo.`
          : `${t.Employees} contam no limite de membros do plano e não podem ter dependentes.`}
      </Alert>
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink href={cancelHref} variant="secondary" size="lg">
          Cancelar
        </ButtonLink>
        <Button type="submit" size="lg" loading={pending}>
          {`Cadastrar ${student ? t.student : t.employee}`}
        </Button>
      </div>
    </Form>
  );
}
