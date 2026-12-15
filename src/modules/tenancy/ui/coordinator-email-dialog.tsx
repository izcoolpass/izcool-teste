"use client";

import { Mail } from "lucide-react";
import { useActionState, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D113 — super admin fixes a mistyped coordinator email before activation; a new invite goes out. */
export function CoordinatorEmailDialog({ schoolId, scopeField = "schoolId", accountId, fullName, email, action }: {
  /** The id of the scope the person administers (a school; a network when `scopeField` says so). */
  schoolId: string;
  scopeField?: "schoolId" | "networkId";
  accountId: string;
  fullName: string;
  email: string;
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("E-mail corrigido. Um novo convite foi para a fila de envio.");
    }
    return result;
  }, null);

  return (
    <>
      <Button variant="secondary" size="md" onPress={() => setOpen(true)}>
        Corrigir e-mail
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Corrigir e-mail do convite" description={fullName} icon={<Mail />} tone="brand" dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          <input type="hidden" name={scopeField} value={schoolId} />
          <input type="hidden" name="accountId" value={accountId} />
          <Alert tone="info" title="O convite antigo deixa de valer">
            O novo convite vai para o e-mail corrigido. O link enviado para {email} deixa de valer quando o novo convite chegar.
          </Alert>
          <FormError state={state} />
          <TextField name="email" type="email" label="E-mail correto" defaultValue={email} autoComplete="off" isRequired errors={fieldErrors(state, "email")} />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              Salvar e reenviar convite
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
