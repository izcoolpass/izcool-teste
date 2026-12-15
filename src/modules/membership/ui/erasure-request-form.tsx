"use client";

import { UserX } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { JUSTIFICATION_MAX } from "../domain/erasure";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * Data-subject request (LGPD art. 18-VI): one card by its code, whatever its status, with the
 * justification that goes to the audit trail. The server re-checks the super admin.
 */
export function ErasureRequestForm({ action }: { action: Action }) {
  const form = useRef<HTMLFormElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    setConfirming(false);
    if (result?.success) {
      toast.success("Cadastro apagado. A lápide ficou registrada.");
      setFormKey((k) => k + 1);
    }
    return result;
  }, null);

  return (
    <form key={formKey} ref={form} action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      <input type="hidden" name="reason" value="data_subject_request" />
      <FormError state={state} title="Não foi possível apagar" />
      <TextField
        name="memberCode"
        label="Código da carteirinha"
        description="Está na carteirinha e na lista da instituição, como ABC-7F4K2."
        autoComplete="off"
        errors={fieldErrors(state, "memberCode")}
      />
      <TextareaField
        name="justification"
        label="Pedido do titular — fica no histórico de auditoria"
        description="Quando e por qual canal chegou. Não escreva nome nem CPF."
        rows={3}
        maxLength={JUSTIFICATION_MAX}
        errors={fieldErrors(state, "justification")}
      />
      <div>
        <Button variant="danger" onPress={() => setConfirming(true)} isDisabled={pending}>
          <UserX aria-hidden />
          Apagar este cadastro
        </Button>
      </div>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Apagar este cadastro de vez?"
        description="Vale para qualquer situação, até um aluno ativo. Não dá para desfazer."
        confirmLabel="Apagar cadastro"
        pending={pending}
        onConfirm={() => form.current?.requestSubmit()}
      >
        <p className="text-body-md">Saem o cadastro, a foto e os dependentes ligados a ele. Fica a lápide e o histórico de validações, sem dono.</p>
      </ConfirmDialog>
    </form>
  );
}
