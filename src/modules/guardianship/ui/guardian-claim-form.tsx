"use client";

import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { toast } from "@/shared/ui/toast-store";
import { CLAIM_SENT_MESSAGE } from "../domain/guardian-request";
import { RELATIONSHIP_LABEL, RELATIONSHIPS } from "../domain/guardianship";

const OPTIONS = RELATIONSHIPS.map((value) => ({ value, label: RELATIONSHIP_LABEL[value] }));

/** D136 — card code, birth date and relationship. The answer is the same whether or not they matched. */
export function GuardianClaimForm({ action }: { action: (state: FormState, data: FormData) => Promise<FormState> }) {
  const [sent, setSent] = useState(0);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Pedido enviado.");
      setSent((n) => n + 1);
    }
    return result;
  }, null);

  return (
    <Form key={sent} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      {state?.success ? <Alert tone="success" title="Pedido enviado">{CLAIM_SENT_MESSAGE}</Alert> : null}
      <FormError state={state} title="Não foi possível enviar o pedido" />
      <MaskedField
        mask="memberCode"
        name="code"
        label="Código da carteirinha do aluno"
        placeholder="ABC-9BGYH"
        autoComplete="off"
        isRequired
        description="Está na carteirinha do aluno."
        errors={fieldErrors(state, "code")}
      />
      <MaskedField mask="date" name="birthDate" label="Data de nascimento do aluno" placeholder="dd/mm/aaaa" autoComplete="off" isRequired errors={fieldErrors(state, "birthDate")} />
      <SelectField name="relationship" label="Parentesco" options={OPTIONS} isRequired errors={fieldErrors(state, "relationship")} />
      <Button type="submit" loading={pending} className="self-start">
        Enviar pedido
      </Button>
    </Form>
  );
}
