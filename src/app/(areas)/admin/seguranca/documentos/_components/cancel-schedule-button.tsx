"use client";

import { useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import { cancelScheduledAction } from "../actions";

/** "Cancelar agendamento" behind a confirmation: the scheduled version is deleted and the current one stays. */
export function CancelScheduleButton({ docType, version }: { docType: string; version: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const data = new FormData();
      data.set("docType", docType);
      data.set("version", version);
      const result = await cancelScheduledAction(null, data);
      setState(result);
      if (result?.success) {
        setOpen(false);
        toast.success("Agendamento cancelado.");
      }
    });

  return (
    <>
      <Button variant="outline" size="sm" onPress={() => setOpen(true)}>
        Cancelar agendamento
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title={`Cancelar o agendamento da versão ${version}?`}
        description="A versão agendada é apagada e a versão atual continua valendo. Você pode publicar outra depois."
        confirmLabel="Cancelar agendamento"
        cancelLabel="Manter agendada"
        pending={pending}
        onConfirm={confirm}
      >
        <FormError state={state} title="Não foi possível cancelar" />
      </ConfirmDialog>
    </>
  );
}
