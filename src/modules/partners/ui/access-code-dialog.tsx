"use client";

import { Smartphone } from "lucide-react";
import { useActionState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { toast } from "@/shared/ui/toast-store";
import type { StaffView } from "../application/read-models";
import { CopyButton } from "./copy-button";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const codeOf = (state: FormState): string | null => {
  const data = state?.success ? (state.data as { code?: unknown } | undefined) : undefined;
  return typeof data?.code === "string" ? data.code : null;
};

function Body({ staff, action, onClose }: { staff: StaffView; action: Action; onClose: () => void }) {
  const [, startTransition] = useTransition();
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Código gerado.");
    return result;
  }, null);
  const code = codeOf(state);
  if (code) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="warning" title="O código aparece só agora">Anote ou copie antes de fechar. Depois dá para gerar outro, mas não ver este de novo.</Alert>
        <p aria-label="Código de atendente" className="select-all rounded-card border border-border bg-subtle p-4 text-center font-mono text-headline-md tracking-widest">{code}</p>
        <div className="flex flex-wrap justify-end gap-2 pb-6">
          <CopyButton text={code} label="Copiar código" done="Código copiado." />
          <Button onPress={onClose}>Já anotei</Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-4">
      <input type="hidden" name="staffId" value={staff.id} />
      <FormError state={state} title="Não foi possível gerar o código" />
      {staff.accessCodeSetAt ? <Alert tone="warning" title="O código atual deixa de valer">Os aparelhos liberados para {staff.displayName} saem do balcão e é preciso digitar o código novo.</Alert> : null}
      <div className="flex flex-wrap justify-end gap-2 pb-6">
        <Button variant="secondary" onPress={onClose} isDisabled={pending}>Cancelar</Button>
        <Button type="submit" loading={pending}>Gerar código</Button>
      </div>
    </form>
  );
}

/**
 * D139 — the personal code of one attendant (`XXXX-XXXX`), shown once. Only its HMAC is kept: closing
 * the dialog loses it for good, and generating a new one switches the attendant's devices off.
 */
export function AccessCodeDialog({ staff, action, open, onOpenChange }: { staff: StaffView; action: Action; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Modal isOpen={open} onOpenChange={onOpenChange} title="Código de acesso" description={`${staff.displayName} usa este código para liberar o aparelho no link do balcão.`} icon={<Smartphone />} tone="brand">
      {open ? <Body staff={staff} action={action} onClose={() => onOpenChange(false)} /> : null}
    </Modal>
  );
}
