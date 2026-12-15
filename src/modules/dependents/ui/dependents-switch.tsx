"use client";

import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { SWITCH_REASON_MAX, SWITCH_REASON_MIN } from "../domain/dependent";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D144 — the super admin turns dependents on or off for one institution, with a reason that stays in the history. */
export function DependentsSwitch({ schoolId, enabled, action }: { schoolId: string; enabled: boolean; action: Action }) {
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success(enabled ? "Dependentes desligados." : "Dependentes liberados.");
    return result;
  }, null);
  return (
    <Form key={String(enabled)} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      <input type="hidden" name="schoolId" value={schoolId} />
      <input type="hidden" name="enabled" value={String(!enabled)} />
      <FormError state={state} title="Não foi possível salvar" />
      <TextareaField name="reason" label="Motivo da alteração" description={`Mínimo ${SWITCH_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`} rows={3} maxLength={SWITCH_REASON_MAX} errors={fieldErrors(state, "reason")} />
      <Button type="submit" variant={enabled ? "danger-outline" : "primary"} loading={pending} className="self-start">
        {enabled ? "Desligar dependentes" : "Liberar dependentes"}
      </Button>
    </Form>
  );
}
