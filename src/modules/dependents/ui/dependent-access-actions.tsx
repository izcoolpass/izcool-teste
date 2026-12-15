"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Bring back a dependent suspended with the holder (D18). The school decides; the action refuses when the holder is not active. */
export function ReactivateDependentButton({ memberId, action }: { memberId: string; action: Action }) {
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Dependente reativado.");
    return result;
  }, null);
  return (
    <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <FormError state={state} title="Não foi possível reativar" />
      <div>
        <Button type="submit" variant="secondary" loading={pending}>
          Reativar
        </Button>
      </div>
    </form>
  );
}

/** An approved dependent of 18 or older with no login: the school types the e-mail and the invite goes out by e-mail (the link never shows here). */
export function InviteDependentAccessButton({ memberId, name, action }: { memberId: string; name: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Convite enviado.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>
        Enviar convite de acesso
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Enviar convite de acesso" description={name} dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="memberId" value={memberId} />
          <FormError state={state} title="Não foi possível enviar o convite" />
          <Alert tone="info" title="O convite vai por e-mail">
            A pessoa recebe o link para criar o acesso. O link não aparece na tela.
          </Alert>
          <TextField name="email" type="email" label="E-mail da pessoa" autoComplete="off" isRequired errors={fieldErrors(state, "email")} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" loading={pending}>
              Enviar convite
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
