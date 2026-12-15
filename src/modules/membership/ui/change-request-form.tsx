"use client";

import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import { CHANGE_FIELD_LABEL, type ChangeField } from "../domain/change-request";

/** US3.4 — the member asks the school to correct their name, CPF or birth date. The school decides. */
export function ChangeRequestForm({ action, org = "escola" }: { action: (state: FormState, data: FormData) => Promise<FormState>; /** escola · empresa (D143). */ org?: string }) {
  const [field, setField] = useState<ChangeField>("full_name");
  const [sent, setSent] = useState(0);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success(`Pedido enviado. A ${org} vai conferir e responder.`);
      setSent((n) => n + 1);
    }
    return result;
  }, null);

  return (
    <Form key={sent} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      <FormError state={state} title="Não foi possível enviar o pedido" />
      <SelectField
        name="field"
        label="O que está errado na carteirinha?"
        value={field}
        onChange={(v) => setField(v === "cpf" || v === "birth_date" ? v : "full_name")}
        options={[
          { value: "full_name", label: CHANGE_FIELD_LABEL.full_name },
          { value: "cpf", label: CHANGE_FIELD_LABEL.cpf },
          { value: "birth_date", label: CHANGE_FIELD_LABEL.birth_date },
        ]}
        errors={fieldErrors(state, "field")}
      />
      {field === "cpf" ? (
        <MaskedField key="cpf" mask="cpf" name="value" label="CPF correto" autoComplete="off" errors={fieldErrors(state, "value")} />
      ) : field === "birth_date" ? (
        <MaskedField key="birth" mask="date" name="value" label="Data de nascimento correta" placeholder="dd/mm/aaaa" autoComplete="off" errors={fieldErrors(state, "value")} />
      ) : (
        <TextField key="name" name="value" label="Nome completo correto" autoComplete="name" description="Escreva como está no seu documento." errors={fieldErrors(state, "value")} />
      )}
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          Enviar pedido
        </Button>
      </div>
    </Form>
  );
}
