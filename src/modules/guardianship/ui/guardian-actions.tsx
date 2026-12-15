"use client";

import { Send, UserMinus } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Resend the invite of a link still waiting: the earlier invite stops working once the new one is delivered. */
export function ResendGuardianButton({ guardianshipId, action }: { guardianshipId: string; action: Action }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      loading={pending}
      onPress={() =>
        start(async () => {
          const data = new FormData();
          data.set("guardianshipId", guardianshipId);
          const result = await action(null, data);
          if (result?.success) toast.success("Convite reenviado. O anterior deixa de valer.");
          else toast.error(result && !result.success ? result.error.message : "Não foi possível reenviar.");
        })
      }
    >
      <Send aria-hidden />
      Reenviar convite
    </Button>
  );
}

/** "Remover" asks for a reason that stays on the link. Access stops at once. */
export function RemoveGuardianDialog({ guardianshipId, guardianName, action }: { guardianshipId: string; guardianName: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Responsável removido. O acesso foi encerrado.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="outline" size="sm" onPress={() => setOpen(true)}>
        <UserMinus aria-hidden />
        Remover
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Remover este responsável?" description={guardianName} icon={<UserMinus />} dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          <input type="hidden" name="guardianshipId" value={guardianshipId} />
          <FormError state={state} />
          <TextareaField name="reason" label="Motivo" rows={3} description="Mínimo 3 caracteres. Fica registrado no vínculo." maxLength={280} errors={fieldErrors(state, "reason")} />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              Remover responsável
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
