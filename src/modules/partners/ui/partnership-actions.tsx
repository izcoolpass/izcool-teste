"use client";

import { useActionState, useState, useTransition } from "react";
import type { ClientKind } from "@/shared/domain/client-terms";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { fieldErrors, type FormState } from "@/shared/ui/form-status";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import type { PartnershipStatusName } from "../application/ports";
import { actionsFor, PARTNERSHIP_REASON_MAX, type Side } from "../domain/invite";
import { partnershipDialogCopy } from "./partnership-copy";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
type Verb = "accept" | "pause" | "resume" | "end";

const LABEL: Record<Verb, string> = { accept: "Aceitar", pause: "Pausar", resume: "Retomar", end: "Encerrar" };
const DONE: Record<Verb, string> = { accept: "Parceria aceita.", pause: "Parceria pausada.", resume: "Parceria retomada.", end: "Parceria encerrada." };

/**
 * US6.2 — the school pauses, resumes or ends; the store accepts or pauses. Pausing and ending ask for a reason
 * the other side reads in its notice (D142). `otherName` is the other side; `clientKind` the school's kind.
 */
export function PartnershipActions({ partnershipId, status, side, otherName, clientKind, action }: { partnershipId: string; status: PartnershipStatusName; side: Side; otherName: string; clientKind: ClientKind | null; action: Action }) {
  const [confirming, setConfirming] = useState<"pause" | "end" | null>(null);
  const [reason, setReason] = useState("");
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setConfirming(null);
      toast.success(DONE[data.get("action") as Verb]);
    }
    return result;
  }, null);
  const verbs = actionsFor(side, status);
  if (verbs.length === 0) return null;
  // While a confirmation is open the error shows inside it: outside, it would sit under the scrim.
  const failure = state && !state.success && !fieldErrors(state, "reason") ? <p role="alert" className="text-label-sm text-denied">{state.error.message}</p> : null;
  const copy = confirming ? partnershipDialogCopy(side, confirming, otherName, clientKind) : null;

  const send = (verb: Verb) => {
    const data = new FormData();
    data.set("partnershipId", partnershipId);
    data.set("action", verb);
    if (verb === "pause" || verb === "end") data.set("reason", reason);
    startTransition(() => run(data));
  };
  const open = (verb: "pause" | "end") => {
    setReason("");
    setConfirming(verb);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {verbs.map((verb) => (
          <Button key={verb} size="sm" variant={verb === "accept" ? "primary" : verb === "end" ? "danger-ghost" : "secondary"} loading={pending && !confirming} onPress={() => (verb === "end" || verb === "pause" ? open(verb) : send(verb))}>
            {LABEL[verb]}
          </Button>
        ))}
      </div>
      {failure && !confirming ? <span className="max-w-64 text-right">{failure}</span> : null}
      <ConfirmDialog
        isOpen={confirming !== null}
        onOpenChange={(isOpen) => (isOpen ? null : setConfirming(null))}
        title={copy?.title ?? ""}
        description={copy?.description}
        confirmLabel={copy?.confirmLabel ?? ""}
        pending={pending}
        onConfirm={() => confirming && send(confirming)}
      >
        <div className="flex flex-col gap-3">
          <TextareaField label="Motivo" isRequired rows={3} maxLength={PARTNERSHIP_REASON_MAX} description={copy?.reasonHelp} value={reason} onChange={setReason} errors={fieldErrors(state, "reason")} />
          {failure}
        </div>
      </ConfirmDialog>
    </div>
  );
}
