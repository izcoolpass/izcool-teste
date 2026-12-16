"use client";

import { KeyRound } from "lucide-react";
import { useState, useTransition } from "react";
import type { Result } from "@/shared/kernel/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Modal } from "@/shared/ui/modal";
import type { StaffView } from "../application/read-models";

export type ShowPinAction = (data: FormData) => Promise<Result<{ pin: string }>>;

/** D169 — reads the PIN only when pressed and forgets it when the dialog closes. Each view is recorded. */
export function ShowPinButton({ staff, action, onChangePin }: { staff: StaffView; action: ShowPinAction; onChangePin: () => void }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result<{ pin: string }> | null>(null);

  function show() {
    const data = new FormData();
    data.set("staffId", staff.id);
    start(async () => {
      setResult(await action(data));
      setOpen(true);
    });
  }

  function close() {
    setOpen(false);
    setResult(null);
  }

  return (
    <>
      <Button variant="secondary" size="sm" loading={pending} onPress={show}>
        Mostrar PIN<span className="sr-only"> de {staff.displayName}</span>
      </Button>
      <Modal isOpen={open} onOpenChange={(next) => (next ? undefined : close())} title="PIN do atendente" description={staff.displayName} icon={<KeyRound />} tone="brand">
        <div className="flex flex-col gap-4 pb-6">
          {result?.success ? (
            <>
              <p className="tabular rounded-card bg-subtle py-5 text-center font-display text-headline-lg font-semibold tracking-widest">{result.data.pin}</p>
              <p className="text-body-md text-muted-foreground">Passe o PIN só para {staff.displayName}. Esta consulta fica registrada com o seu nome e o horário.</p>
            </>
          ) : result ? (
            <Alert tone="warning" title="Não foi possível mostrar o PIN">{result.error.message}</Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {result && !result.success && result.error.code === "PRECONDITION_FAILED" ? (
              <Button variant="secondary" onPress={() => { close(); onChangePin(); }}>Trocar PIN</Button>
            ) : null}
            <Button onPress={close}>Fechar</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
