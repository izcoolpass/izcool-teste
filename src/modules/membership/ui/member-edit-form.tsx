"use client";

import { Briefcase, GraduationCap, UserRound } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useTransition, type ReactNode } from "react";
import { Form } from "react-aria-components";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { TextField } from "@/shared/ui/text-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import type { RegistrableKind } from "../domain/member";
import { EDIT_REASON_MAX, EDIT_REASON_MIN, LOCKED_MESSAGE } from "../domain/member-edit";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** What the form starts with, already formatted for the screen (dates as dd/mm/aaaa, phone with DDD). */
export interface MemberEditFormValues {
  memberId: string;
  fullName: string;
  cpfMasked: string;
  birthDate: string;
  email: string;
  /** The login e-mail (masked) the read-only block shows; never posted. */
  loginEmail: string;
  phone: string;
  enrollmentCode: string;
  course: string;
  classGroup: string;
  validUntil: string;
  jobTitle: string;
  department: string;
}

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

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value || "—"}</dd>
    </div>
  );
}

/**
 * D128 — edit one member. `identityLocked` (school staff, person already activated) shows name, CPF,
 * birth date and e-mail read-only and does not post them; the server refuses them anyway.
 * `admin` asks for the reason the support audit keeps. Success: toast, then back to `doneHref`.
 */
export function MemberEditForm({ kind, values, identityLocked, admin, action, doneHref, hidden = {}, terms: t = clientTerms(null) }: {
  kind: RegistrableKind;
  values: MemberEditFormValues;
  identityLocked: boolean;
  admin: boolean;
  action: Action;
  doneHref: Route;
  /** Extra identifiers the action needs (the platform admin sends the school of the route). */
  hidden?: Record<string, string>;
  /** The words of the client's kind (D143); the admin page reads as a school. */
  terms?: ClientTerms;
}) {
  const router = useRouter();
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Alterações salvas. Elas ficam no histórico do cadastro.");
      router.push(doneHref);
    }
    return result;
  }, null);
  // keepFormSubmit: a refused save keeps everything typed.
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);
  const student = kind === "student";

  return (
    <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-6">
      <input type="hidden" name="memberId" value={values.memberId} />
      <input type="hidden" name="kind" value={kind} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <FormError state={state} title="Não foi possível salvar" />
      <Section icon={<UserRound />} title="Dados pessoais" description={identityLocked ? "Estes dados vêm do cadastro da pessoa." : admin ? "Nome, CPF, data de nascimento e contatos da pessoa." : "Nome, CPF e data de nascimento só mudam aqui enquanto a pessoa não ativa a conta."}>
        {identityLocked ? (
          <>
            <Alert tone="info" title="Nome, CPF e data de nascimento travados" className="sm:col-span-2">
              {LOCKED_MESSAGE}
            </Alert>
            <dl className="grid gap-3 text-body-md sm:col-span-2 sm:grid-cols-2">
              <ReadOnly label="Nome completo" value={values.fullName} />
              <ReadOnly label="CPF" value={values.cpfMasked} />
              <ReadOnly label="Data de nascimento" value={values.birthDate} />
              <ReadOnly label="E-mail (login da pessoa)" value={values.loginEmail} />
            </dl>
          </>
        ) : (
          <>
            <TextField name="fullName" label="Nome completo" className="sm:col-span-2" autoComplete="off" defaultValue={values.fullName} errors={err("fullName")} />
            <MaskedField mask="cpf" name="cpf" label="Novo CPF (deixe vazio para manter)" autoComplete="off" description={`CPF atual: ${values.cpfMasked}`} errors={err("cpf")} />
            <MaskedField mask="date" name="birthDate" label="Data de nascimento" placeholder="dd/mm/aaaa" autoComplete="off" defaultValue={values.birthDate} errors={err("birthDate")} />
            <TextField name="email" type="email" label="E-mail" optional autoComplete="off" spellCheck="false" defaultValue={values.email} errors={err("email")} />
          </>
        )}
        <MaskedField mask="phone" name="phone" label="Celular" optional autoComplete="off" defaultValue={values.phone} errors={err("phone")} />
      </Section>

      {student ? (
        <Section icon={<GraduationCap />} title="Matrícula" description="Atualize turma, curso e a validade quando a matrícula for renovada.">
          <TextField name="enrollmentCode" label="Número de matrícula" optional defaultValue={values.enrollmentCode} errors={err("enrollmentCode")} />
          <MaskedField mask="date" name="validUntil" label="Validade da carteirinha" placeholder="dd/mm/aaaa" defaultValue={values.validUntil} description={values.validUntil ? `Obrigatória para ${t.student}.` : "Cadastro antigo sem validade: vale enquanto a matrícula estiver ativa. Preencha para a carteirinha vencer no fim do ano letivo."} errors={err("validUntil")} />
          <TextField name="course" label="Curso" optional defaultValue={values.course} errors={err("course")} />
          <TextField name="classGroup" label="Turma" optional defaultValue={values.classGroup} errors={err("classGroup")} />
        </Section>
      ) : (
        <Section icon={<Briefcase />} title="Vínculo" description={`Cargo e setor aparecem só para a ${t.org}.`}>
          <TextField name="jobTitle" label="Cargo" optional defaultValue={values.jobTitle} errors={err("jobTitle")} />
          <TextField name="department" label="Setor" optional defaultValue={values.department} errors={err("department")} />
        </Section>
      )}

      {admin ? (
        <Card>
          <TextareaField name="reason" label="Motivo da alteração" rows={3} maxLength={EDIT_REASON_MAX} description={`Obrigatório, no mínimo ${EDIT_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`} errors={err("reason")} />
        </Card>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink href={doneHref} variant="secondary" size="lg">
          Cancelar
        </ButtonLink>
        <Button type="submit" size="lg" loading={pending}>
          Salvar alterações
        </Button>
      </div>
    </Form>
  );
}
