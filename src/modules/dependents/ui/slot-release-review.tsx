"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { SLOT_DECISION_REASON_MAX, SLOT_DECISION_REASON_MIN } from "../domain/slot-request";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D160 — free the slot now or keep the lock with a reason the holder reads. `schoolId` only for the super admin. */
export function SlotReleaseReview({ requestId, summary, action, schoolId }: { requestId: string; summary: string; action: Action; schoolId?: string }) {
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approveState, setApproveState] = useState<FormState>(null);
  const [pending, startTransition] = useTransition();

  const approve = () => {
    const data = new FormData();
    data.set("requestId", requestId);
    data.set("decision", "approve");
    if (schoolId) data.set("schoolId", schoolId);
    startTransition(async () => {
      const result = await action(null, data);
      setApproveState(result);
      if (result?.success) {
        setApproving(false);
        toast.success("Vaga liberada. O titular recebeu um aviso.");
      }
    });
  };

  const [rejectState, reject, rejectPending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setRejecting(false);
      toast.success("Pedido recusado. O titular recebeu o motivo.");
    }
    return result;
  }, null);

  return (
    <div className="grid grid-cols-2 gap-3">
      <Button variant="danger-outline" onPress={() => setRejecting(true)}>
        Recusar
      </Button>
      <Button onPress={() => setApproving(true)}>Liberar vaga</Button>

      <ConfirmDialog isOpen={approving} onOpenChange={setApproving} title="Liberar esta vaga agora?" description={summary} confirmLabel="Liberar vaga" destructive={false} pending={pending} onConfirm={approve}>
        <div className="flex flex-col gap-3">
          <FormError state={approveState} title="Não foi possível liberar" />
          <p className="text-body-md text-muted-foreground">A trava acaba na hora e o titular pode pedir outro dependente nesta vaga. A decisão fica no histórico.</p>
        </div>
      </ConfirmDialog>

      <Modal isOpen={rejecting} onOpenChange={setRejecting} title="Recusar o pedido" description={summary} dismissable={!rejectPending}>
        <form action={reject} onSubmit={keepFormSubmit(reject)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="decision" value="reject" />
          {schoolId ? <input type="hidden" name="schoolId" value={schoolId} /> : null}
          <FormError state={rejectState} title="Não foi possível recusar" />
          <TextareaField
            name="reason"
            label="Motivo — o titular recebe esta resposta"
            description={`De ${SLOT_DECISION_REASON_MIN} a ${SLOT_DECISION_REASON_MAX} caracteres. A vaga continua travada até o fim do prazo.`}
            rows={3}
            maxLength={SLOT_DECISION_REASON_MAX}
            isRequired
            errors={fieldErrors(rejectState, "reason")}
          />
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
