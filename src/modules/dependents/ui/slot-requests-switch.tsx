"use client";

import { CircleCheck, CircleOff } from "lucide-react";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { SWITCH_REASON_MAX, SWITCH_REASON_MIN } from "../domain/dependent";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D160 — "Permitir pedidos para liberar vaga". The institution's admin switches it for their own school; the
 * super admin passes `schoolId` and writes a reason that stays in the history.
 */
export function SlotRequestsSwitch({ enabled, action, schoolId }: { enabled: boolean; action: Action; schoolId?: string }) {
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success(enabled ? "Pedidos para liberar vaga desligados." : "Pedidos para liberar vaga permitidos.");
    return result;
  }, null);
  return (
    <Form key={String(enabled)} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      {schoolId ? <input type="hidden" name="schoolId" value={schoolId} /> : null}
      <input type="hidden" name="enabled" value={String(!enabled)} />
      <p className="flex flex-wrap items-center gap-2 text-body-md">
        Situação:
        {enabled ? (
          <Badge tone="success" icon={<CircleCheck aria-hidden />}>Permitidos</Badge>
        ) : (
          <Badge tone="neutral" icon={<CircleOff aria-hidden />}>Desligados</Badge>
        )}
      </p>
      <FormError state={state} title="Não foi possível salvar" />
      {schoolId ? (
        <TextareaField name="reason" label="Motivo da alteração" description={`Mínimo ${SWITCH_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`} rows={3} maxLength={SWITCH_REASON_MAX} errors={fieldErrors(state, "reason")} />
      ) : null}
      <Button type="submit" variant={enabled ? "danger-outline" : "primary"} loading={pending} className="self-start">
        {enabled ? "Desligar pedidos de vaga" : "Permitir pedidos de vaga"}
      </Button>
    </Form>
  );
}
