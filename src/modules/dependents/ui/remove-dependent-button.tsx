"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { REASON_MAX, REASON_MIN, SWITCH_REASON_MIN } from "../domain/dependent";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Remove an approved dependent, with a reason that stays in the audit trail. The slot stays locked until the 6 months end. */
/** `schoolId` only for the super admin (support removal, D160); the institution's school comes from the profile. */
export function RemoveDependentButton({ memberId, name, action, schoolId }: { memberId: string; name: string; action: Action; schoolId?: string }) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Dependente removido.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="danger-outline" onPress={() => setOpen(true)} aria-label={`Remover ${name}`}>
        Remover
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Remover este dependente?" description={name} tone="danger" dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="memberId" value={memberId} />
          {schoolId ? <input type="hidden" name="schoolId" value={schoolId} /> : null}
          <FormError state={state} title="Não foi possível remover" />
          <Alert tone="warning" title="A vaga continua travada">
            A carteirinha deixa de valer na hora, mas a vaga só fica livre quando os 6 meses da aprovação terminarem.
          </Alert>
          <TextareaField name="reason" label="Motivo — fica no histórico de auditoria" description={`Mínimo ${schoolId ? SWITCH_REASON_MIN : REASON_MIN} caracteres.`} rows={3} maxLength={REASON_MAX} errors={fieldErrors(state, "reason")} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              Remover dependente
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** The holder withdraws a request still waiting; nothing was locked, so no reason is asked. */
export function WithdrawDependentButton({ memberId, action }: { memberId: string; action: Action }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      loading={pending}
      onPress={() =>
        start(async () => {
          const data = new FormData();
          data.set("memberId", memberId);
          data.set("reason", "Pedido retirado pelo titular.");
          const result = await action(null, data);
          if (result?.success) toast.success("Pedido retirado.");
          else toast.error(result && !result.success ? result.error.message : "Não foi possível retirar o pedido.");
        })
      }
    >
      Retirar pedido
    </Button>
  );
}
