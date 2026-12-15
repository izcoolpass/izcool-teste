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
import { REASON_MAX } from "../domain/dependent";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Approve (the slot locks for 6 months) or refuse with a reason the holder reads. The server re-checks every rule. */
export function DependentReview({ memberId, summary, adult, action, disabled }: { memberId: string; summary: string; adult: boolean; action: Action; disabled: boolean }) {
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approveState, setApproveState] = useState<FormState>(null);
  const [pending, startTransition] = useTransition();

  const approve = () => {
    const data = new FormData();
    data.set("memberId", memberId);
    data.set("decision", "approve");
    startTransition(async () => {
      const result = await action(null, data);
      setApproveState(result);
      if (result?.success) {
        setApproving(false);
        toast.success(adult ? "Dependente aprovado. A pessoa recebe um convite por e-mail." : "Dependente aprovado. O titular recebeu um aviso por e-mail.");
      }
    });
  };

  const [rejectState, reject, rejectPending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setRejecting(false);
      toast.success("Pedido recusado. O titular recebe o motivo por e-mail.");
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

      <ConfirmDialog isOpen={approving} onOpenChange={setApproving} title="Aprovar este dependente?" description={summary} confirmLabel="Aprovar dependente" destructive={false} pending={pending} onConfirm={approve}>
        <div className="flex flex-col gap-3">
          <FormError state={approveState} title="Não foi possível aprovar" />
          <Alert tone="info" title="A vaga trava por 6 meses">
            Confira o parentesco e os dados. A decisão fica no histórico de auditoria.
          </Alert>
        </div>
      </ConfirmDialog>

      <Modal isOpen={rejecting} onOpenChange={setRejecting} title="Recusar o pedido" description={summary} dismissable={!rejectPending}>
        <form action={reject} onSubmit={keepFormSubmit(reject)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="memberId" value={memberId} />
          <input type="hidden" name="decision" value="reject" />
          <FormError state={rejectState} title="Não foi possível recusar" />
          <TextareaField name="reason" label="Motivo — o titular recebe esta resposta por e-mail" description="Mínimo 3 caracteres." rows={3} maxLength={REASON_MAX} errors={fieldErrors(rejectState, "reason")} />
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
