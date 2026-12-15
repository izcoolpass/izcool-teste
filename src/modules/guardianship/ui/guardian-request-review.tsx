"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { REFUSAL_REASON_MAX } from "../domain/guardian-request";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Approve (the link is active at once) or refuse with a reason the requester reads. The server re-checks every rule. */
export function GuardianRequestReview({ requestId, summary, action, disabled }: { requestId: string; summary: string; action: Action; disabled: boolean }) {
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approveState, setApproveState] = useState<FormState>(null);
  const [pending, startTransition] = useTransition();

  const approve = () => {
    const data = new FormData();
    data.set("requestId", requestId);
    data.set("decision", "approve");
    startTransition(async () => {
      const result = await action(null, data);
      setApproveState(result);
      if (result?.success) {
        setApproving(false);
        toast.success("Responsável vinculado. Ele recebeu um aviso por e-mail.");
      }
    });
  };

  const [rejectState, reject, rejectPending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setRejecting(false);
      toast.success("Pedido recusado. A pessoa recebe o motivo por e-mail.");
    }
    return result;
  }, null);

  return (
    <div className="grid grid-cols-2 gap-3">
      <Button variant="danger-outline" onPress={() => setRejecting(true)} isDisabled={disabled}>
        Recusar
      </Button>
      <Button onPress={() => setApproving(true)} isDisabled={disabled}>
        Aprovar
      </Button>

      <ConfirmDialog isOpen={approving} onOpenChange={setApproving} title="Aprovar este responsável?" description={summary} confirmLabel="Aprovar e vincular" destructive={false} pending={pending} onConfirm={approve}>
        <div className="flex flex-col gap-3">
          <FormError state={approveState} title="Não foi possível aprovar" />
          <Alert tone="info" title="O acesso começa na hora">
            Confira se quem pediu é mesmo da família. A pessoa passa a abrir a carteirinha do aluno e a pedir correções. A decisão fica no histórico de auditoria.
          </Alert>
        </div>
      </ConfirmDialog>

      <Modal isOpen={rejecting} onOpenChange={setRejecting} title="Recusar o pedido" description={summary} dismissable={!rejectPending}>
        <form action={reject} onSubmit={keepFormSubmit(reject)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="decision" value="reject" />
          <FormError state={rejectState} title="Não foi possível recusar" />
          <TextareaField name="reason" label="Motivo — quem pediu recebe esta resposta por e-mail" description="De 10 a 300 caracteres." rows={3} maxLength={REFUSAL_REASON_MAX} errors={fieldErrors(rejectState, "reason")} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setRejecting(false)} isDisabled={rejectPending}>
              Voltar
            </Button>
            <Button type="submit" variant="danger" loading={rejectPending}>
              Recusar pedido
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
