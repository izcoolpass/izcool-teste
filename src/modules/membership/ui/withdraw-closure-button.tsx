"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";

/** D163 — takes back a closure request made by mistake. The action revalidates the page. */
export function WithdrawClosureButton({ action }: { action: () => Promise<FormState> }) {
  const [confirming, setConfirming] = useState(false);
  const [state, submit, pending] = useActionState(async () => {
    const result = await action();
    setConfirming(false);
    if (result?.success) toast.success("Pedido retirado. A sua conta continua ativa.");
    return result;
  }, null);
  const [, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <FormError state={state} title="Não foi possível retirar o pedido" />
      <Button variant="secondary" onPress={() => setConfirming(true)} isDisabled={pending} className="self-start">Retirar o pedido</Button>
      <ConfirmDialog
        isOpen={confirming} onOpenChange={setConfirming} title="Retirar o pedido de encerramento?" description="A sua conta continua ativa, como está hoje."
        confirmLabel="Retirar o pedido" pending={pending} onConfirm={() => startTransition(() => submit())}
      >
        <p className="text-body-md">Se mudar de ideia, você pode enviar outro pedido 24 horas depois do primeiro.</p>
      </ConfirmDialog>
    </div>
  );
}
