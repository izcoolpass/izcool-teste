"use client";

import { CircleCheck, CircleX } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { CLOSURE_STATUS_LABEL } from "../domain/closure";
import { SupportActionDialog, type SupportAction } from "./support-action-dialog";

interface Target {
  requestId: string;
  accountId: string;
}

/** Novo / Em contato and the team's notes, saved together. */
export function ClosureProgressForm({ requestId, accountId, status, note, action }: Target & { status: "new" | "in_contact"; note: string; action: SupportAction }) {
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Andamento salvo.");
    return result;
  }, null);
  return (
    <Card aria-labelledby="andamento-title">
      <CardHeader id="andamento-title" title="Andamento" description="Só a equipe da izcool vê estas notas." />
      <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="accountId" value={accountId} />
        <FormError state={state} title="Não foi possível salvar" />
        <SelectField
          name="status" label="Situação" defaultValue={status} className="max-w-xs" errors={fieldErrors(state, "status")}
          options={(["new", "in_contact"] as const).map((value) => ({ value, label: CLOSURE_STATUS_LABEL[value] }))}
        />
        <TextareaField name="note" label="Notas internas" optional rows={4} maxLength={2000} defaultValue={note} description="O que foi combinado e o que falta. Até 2000 caracteres." errors={fieldErrors(state, "note")} />
        <Button type="submit" variant="secondary" loading={pending} className="self-start">Salvar andamento</Button>
      </form>
    </Card>
  );
}

/** Cancel (nothing changes in the account) or conclude (roles removed, password asked). The server re-checks everything. */
export function ClosureDecision({ requestId, accountId, fullName, blocked, cancel, conclude }: Target & { fullName: string; blocked: boolean; cancel: SupportAction; conclude: SupportAction }) {
  const request = () => <input type="hidden" name="requestId" value={requestId} />;
  return (
    <div className="flex flex-wrap gap-3">
      <SupportActionDialog
        accountId={accountId} description={fullName} action={cancel} triggerLabel="Cancelar pedido" triggerIcon={<CircleX />} title="Cancelar este pedido?" icon={<CircleX />}
        consequence="A conta continua como está. A pessoa recebe um e-mail com o motivo que você escrever abaixo."
        confirmLabel="Cancelar pedido" successMessage="Pedido cancelado. A pessoa recebe um e-mail."
      >
        {request}
      </SupportActionDialog>
      {blocked ? null : (
        <SupportActionDialog
          accountId={accountId} description={fullName} action={conclude} triggerLabel="Concluir encerramento" triggerIcon={<CircleCheck />} title="Concluir o encerramento?" icon={<CircleCheck />} destructive requirePassword
          consequence="A pessoa perde todos os acessos de equipe agora e sai de todos os aparelhos. Alunos, lojas e instituições não são apagados. Se ela tiver carteirinha, a carteirinha continua."
          confirmLabel="Concluir encerramento" successMessage="Encerramento concluído. Os acessos foram removidos."
        >
          {request}
        </SupportActionDialog>
      )}
    </div>
  );
}
