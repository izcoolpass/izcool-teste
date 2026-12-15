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

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Approve (applies the correction at once) or reject with a reason. The server re-checks the school. */
export function ChangeRequestReview({ requestId, summary, action }: { requestId: string; summary: string; action: Action }) {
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
        toast.success("Correção aplicada na carteirinha.");
      }
    });
  };

  const [rejectState, reject, rejectPending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setRejecting(false);
      toast.success("Pedido recusado. O motivo fica registrado.");
    }
    return result;
  }, null);

  return (
    <div className="grid grid-cols-2 gap-3">
      <Button variant="danger-outline" onPress={() => setRejecting(true)}>
        Recusar
      </Button>
      <Button onPress={() => setApproving(true)}>
        Aprovar
      </Button>

      <ConfirmDialog
        isOpen={approving}
        onOpenChange={setApproving}
        title="Aplicar esta correção?"
        description={summary}
        confirmLabel="Aprovar e corrigir"
        destructive={false}
        pending={pending}
        onConfirm={approve}
      >
        <div className="flex flex-col gap-3">
          <FormError state={approveState} title="Não foi possível aprovar" />
          <Alert tone="info" title="A carteirinha muda na hora">
            Confira o dado com um documento antes de aprovar. A decisão fica no histórico de auditoria.
          </Alert>
        </div>
      </ConfirmDialog>

      <Modal isOpen={rejecting} onOpenChange={setRejecting} title="Recusar o pedido" description={summary} dismissable={!rejectPending}>
        <form action={reject} onSubmit={keepFormSubmit(reject)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="decision" value="reject" />
          <FormError state={rejectState} title="Não foi possível recusar" />
          <TextareaField name="reason" label="Motivo — quem pediu vê esta resposta" rows={3} maxLength={280} errors={fieldErrors(rejectState, "reason")} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setRejecting(false)} isDisabled={rejectPending}>
              Cancelar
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
