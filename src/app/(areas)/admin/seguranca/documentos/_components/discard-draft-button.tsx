"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import { discardDraftAction } from "../actions";

/** "Descartar rascunho" behind a confirmation. The action revalidates the page, which remounts the editor on the text in force. */
export function DiscardDraftButton({ docType, disabled }: { docType: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const data = new FormData();
      data.set("docType", docType);
      const result = await discardDraftAction(null, data);
      setState(result);
      if (result?.success) {
        setOpen(false);
        toast.success("Rascunho descartado");
      }
    });

  return (
    <>
      <Button variant="ghost" isDisabled={disabled} onPress={() => setOpen(true)}>
        <Trash2 aria-hidden />
        Descartar rascunho
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Descartar o rascunho?"
        description="O texto volta para a versão vigente."
        confirmLabel="Descartar rascunho"
        cancelLabel="Manter rascunho"
        pending={pending}
        onConfirm={confirm}
      >
        <FormError state={state} title="Não foi possível descartar" />
      </ConfirmDialog>
    </>
  );
}
