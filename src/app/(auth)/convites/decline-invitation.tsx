"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";

/** D175 — "Recusar" asks first: the invitation is gone for good and the super admin has to send a new one. */
export function DeclineInvitation({ invitationId, scopeName, action }: { invitationId: string; scopeName: string; action: (state: FormState, data: FormData) => Promise<FormState> }) {
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Convite recusado.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="outline" size="lg" onPress={() => setOpen(true)}>
        Recusar
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Recusar este convite?"
        description={`Você não terá o acesso de ${scopeName}. Para ter o acesso depois, será preciso um novo convite.`}
        confirmLabel="Recusar convite"
        pending={pending}
        onConfirm={() => {
          const data = new FormData();
          data.set("invitationId", invitationId);
          startTransition(() => submit(data));
        }}
      >
        <FormError state={state} />
      </ConfirmDialog>
    </>
  );
}
