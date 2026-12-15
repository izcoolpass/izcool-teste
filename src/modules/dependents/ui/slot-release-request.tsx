"use client";

import { useActionState, useState } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { SLOT_REQUEST_REASON_MAX, SLOT_REQUEST_REASON_MIN } from "../domain/slot-request";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D160 — the holder asks the institution to free one locked slot, once per lock, with a written reason. */
export function SlotReleaseRequest({ slotIndex, org, action }: { slotIndex: number; org: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Pedido enviado.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)} className="self-start">
        Pedir para liberar a vaga
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title={`Pedir para liberar a vaga ${slotIndex}`} description={`A ${org} lê o motivo e decide. Cada trava aceita um pedido só.`} dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="slotIndex" value={slotIndex} />
          <FormError state={state} title="Não foi possível enviar o pedido" />
          <TextareaField
            name="reason"
            label="Por que você precisa da vaga agora?"
            description={`De ${SLOT_REQUEST_REASON_MIN} a ${SLOT_REQUEST_REASON_MAX} caracteres.`}
            rows={4}
            maxLength={SLOT_REQUEST_REASON_MAX}
            isRequired
            errors={fieldErrors(state, "reason")}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" loading={pending}>
              Enviar pedido
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
