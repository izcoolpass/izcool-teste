"use client";

import { UserPlus } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import { RELATIONSHIP_LABEL, RELATIONSHIPS } from "../domain/guardianship";

const OPTIONS = RELATIONSHIPS.map((value) => ({ value, label: RELATIONSHIP_LABEL[value] }));

/** "Adicionar responsável": name, e-mail and relationship. The server decides between access at once and an invite. */
export function AddGuardianDialog({ memberId, memberName, action }: { memberId: string; memberName: string; action: (state: FormState, data: FormData) => Promise<FormState> }) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      const status = (result.data as { status?: string }).status;
      toast.success(status === "active" ? "Responsável vinculado. Ele recebeu um aviso por e-mail." : "Convite enviado por e-mail.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="secondary" size="sm" onPress={() => setOpen(true)}>
        <UserPlus aria-hidden />
        Adicionar responsável
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Adicionar responsável" description={memberName} icon={<UserPlus />} tone="brand" dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          <input type="hidden" name="memberId" value={memberId} />
          <FormError state={state} />
          <TextField name="fullName" label="Nome completo" autoComplete="off" isRequired errors={fieldErrors(state, "fullName")} />
          <TextField
            name="email"
            type="email"
            label="E-mail"
            autoComplete="off"
            isRequired
            errors={fieldErrors(state, "email")}
            description="Se a pessoa já tem conta, o acesso é liberado na hora. Se não, ela recebe um convite para criar a senha."
          />
          <SelectField name="relationship" label="Parentesco" options={OPTIONS} isRequired errors={fieldErrors(state, "relationship")} />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" loading={pending}>
              Adicionar
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
