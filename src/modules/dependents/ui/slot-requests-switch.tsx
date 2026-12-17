"use client";

import { CircleCheck, CircleOff } from "lucide-react";
import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { Switch } from "@/shared/ui/switch";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { SWITCH_REASON_MAX, SWITCH_REASON_MIN } from "../domain/dependent";
import { SLOT_LIMIT_LABEL, SLOT_LIMIT_MONTHS_OPTIONS, SLOT_WAIT_DAYS_OPTIONS, SLOT_WAIT_LABEL, type SlotRules } from "../domain/slot-request";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const WAIT = SLOT_WAIT_DAYS_OPTIONS.map((n) => ({ value: String(n), label: SLOT_WAIT_LABEL[n] }));
const LIMIT = SLOT_LIMIT_MONTHS_OPTIONS.map((n) => ({ value: String(n), label: SLOT_LIMIT_LABEL[n] }));

/**
 * D160/D180 — the rules of the request to free a locked slot: on or off, the wait and the limit. The institution's
 * admin saves them for their own school; the super admin passes `schoolId` and writes a reason that stays in the history.
 */
export function SlotRequestsSwitch({ rules, action, schoolId }: { rules: SlotRules; action: Action; schoolId?: string }) {
  const [on, setOn] = useState(rules.enabled);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Regras salvas.");
    return result;
  }, null);
  return (
    <Form key={`${rules.enabled}-${rules.waitDays}-${rules.limitMonths}`} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      {schoolId ? <input type="hidden" name="schoolId" value={schoolId} /> : null}
      <input type="hidden" name="enabled" value={String(on)} />
      <p className="flex flex-wrap items-center gap-2 text-body-md">
        Situação:
        {rules.enabled ? (
          <Badge tone="success" icon={<CircleCheck aria-hidden />}>Permitidos</Badge>
        ) : (
          <Badge tone="neutral" icon={<CircleOff aria-hidden />}>Desligados</Badge>
        )}
      </p>
      <Switch isSelected={on} onChange={setOn}>Permitir pedidos para liberar vaga</Switch>
      <SelectField
        name="waitDays" label="Espera para pedir" options={WAIT} defaultValue={String(rules.waitDays)} isRequired
        description="Quanto tempo depois da remoção, ou de uma recusa, o titular pode pedir."
        errors={fieldErrors(state, "waitDays")}
      />
      <SelectField
        name="limitMonths" label="Limite de liberações" options={LIMIT} defaultValue={String(rules.limitMonths)} isRequired
        description="Quantas vagas liberadas cada titular pode ter, todas as vagas juntas. Uma recusa não conta."
        errors={fieldErrors(state, "limitMonths")}
      />
      <FormError state={state} title="Não foi possível salvar" />
      {schoolId ? (
        <TextareaField name="reason" label="Motivo da alteração" description={`Mínimo ${SWITCH_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`} rows={3} maxLength={SWITCH_REASON_MAX} errors={fieldErrors(state, "reason")} />
      ) : null}
      <Button type="submit" loading={pending} className="self-start">Salvar</Button>
    </Form>
  );
}
