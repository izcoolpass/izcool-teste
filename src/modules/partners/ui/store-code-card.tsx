"use client";

import { KeyRound, RefreshCw } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { formatDate } from "@/shared/ui/format";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { Modal } from "@/shared/ui/modal";
import type { CounterDeviceView } from "../application/read-models";
import { CopyButton } from "./copy-button";
import { StoreDevices } from "./store-devices";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const HOW_IT_WORKS = "Use este código uma vez em cada computador ou celular do balcão. Depois, cada atendente entra só com o PIN dele.";

const codeOf = (state: FormState): string | null => {
  const data = state?.success ? (state.data as { code?: unknown } | undefined) : undefined;
  return typeof data?.code === "string" ? data.code : null;
};

/** The code just generated: shown once, with the copy button and how it is used. Closing loses it for good. */
function NewCodeModal({ code, onClose }: { code: string | null; onClose: () => void }) {
  return (
    <Modal isOpen={code !== null} onOpenChange={(open) => (open ? undefined : onClose())} title="Código da loja" description={HOW_IT_WORKS} icon={<KeyRound />} tone="brand" dismissable={false}>
      {code ? (
        <div className="flex flex-col gap-4">
          <p aria-label="Código da loja" className="select-all rounded-card border border-border bg-subtle p-4 text-center font-mono text-headline-md tracking-widest">{code}</p>
          <Alert tone="warning" title="O código aparece só agora">Copie ou anote antes de fechar. Depois dá para gerar outro, mas não ver este de novo.</Alert>
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <CopyButton text={code} label="Copiar código" done="Código copiado." />
            <Button onPress={onClose}>Já anotei</Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

/**
 * D159 — the store's ONE activation code for the counter link: when it was generated, "Gerar (novo) código" behind a
 * confirmation (every device of the store is signed out), the code shown once, and the devices it released.
 */
export function StoreCodeCard({ setAt, devices, actions }: { setAt: string | null; devices: readonly CounterDeviceView[]; actions: { generate: Action; revoke: Action } }) {
  const [confirming, setConfirming] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await actions.generate(previous, data);
    const code = codeOf(result);
    if (code) {
      setConfirming(false);
      setShown(code);
    }
    return result;
  }, null);
  const label = setAt ? "Gerar novo código" : "Gerar código";
  return (
    <Card aria-labelledby="codigo-loja">
      <CardHeader
        id="codigo-loja"
        title="Código da loja"
        description={`Libera os computadores e celulares do balcão. ${HOW_IT_WORKS}`}
        action={<Button variant={setAt ? "secondary" : "primary"} size="sm" onPress={() => setConfirming(true)}>{setAt ? <RefreshCw aria-hidden /> : <KeyRound aria-hidden />} {label}</Button>}
      />
      <p className="flex flex-wrap items-center gap-2 text-body-md">
        {setAt ? <Badge tone="success">Gerado</Badge> : <Badge tone="warning">Nunca gerado</Badge>}
        <span className="text-muted-foreground">{setAt ? `Gerado em ${formatDate(setAt)}. Por segurança, o código não aparece de novo.` : "Sem o código, nenhum aparelho novo entra no balcão."}</span>
      </p>
      <StoreDevices devices={devices} revoke={actions.revoke} />
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={setAt ? "Gerar um novo código da loja?" : "Gerar o código da loja?"}
        description="Todos os aparelhos da loja serão desconectados do balcão. Em cada computador ou celular do balcão, alguém precisa digitar o código novo uma vez. Os PINs dos atendentes não mudam."
        confirmLabel={label}
        pending={pending}
        onConfirm={() => startTransition(() => run(new FormData()))}
      >
        <FormError state={state} title="Não foi possível gerar o código" />
      </ConfirmDialog>
      <NewCodeModal code={shown} onClose={() => setShown(null)} />
    </Card>
  );
}
