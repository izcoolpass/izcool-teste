"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import type { FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import type { PartnershipStatusName } from "../application/ports";
import { actionsFor, type Side } from "../domain/invite";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
type Verb = "accept" | "pause" | "resume" | "end";

const LABEL: Record<Verb, string> = { accept: "Aceitar", pause: "Pausar", resume: "Retomar", end: "Encerrar" };
const DONE: Record<Verb, string> = { accept: "Parceria aceita.", pause: "Parceria pausada.", resume: "Parceria retomada.", end: "Parceria encerrada." };

/** US6.2 — the school pauses, resumes or ends; the store accepts or pauses. The server checks the same table. */
export function PartnershipActions({ partnershipId, status, side, storeName, action }: { partnershipId: string; status: PartnershipStatusName; side: Side; storeName: string; action: Action }) {
  const [confirming, setConfirming] = useState<"pause" | "end" | null>(null);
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
  const failure = state && !state.success ? <p role="alert" className="text-label-sm text-denied">{state.error.message}</p> : null;

  const send = (verb: Verb) => {
    const data = new FormData();
    data.set("partnershipId", partnershipId);
    data.set("action", verb);
    startTransition(() => run(data));
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {verbs.map((verb) => (
          <Button key={verb} size="sm" variant={verb === "accept" ? "primary" : verb === "end" ? "danger-ghost" : "secondary"} loading={pending && !confirming} onPress={() => (verb === "end" || verb === "pause" ? setConfirming(verb) : send(verb))}>
            {LABEL[verb]}
          </Button>
        ))}
      </div>
      {failure && !confirming ? <span className="max-w-64 text-right">{failure}</span> : null}
      <ConfirmDialog
        isOpen={confirming === "end"}
        onOpenChange={(open) => setConfirming(open ? "end" : null)}
        title={`Encerrar a parceria com ${storeName}?`}
        description="Os benefícios da loja saem do catálogo e deixam de valer no balcão. A loja pode ser convidada de novo depois."
        confirmLabel="Encerrar parceria"
        pending={pending}
        onConfirm={() => send("end")}
      >
        {failure}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={confirming === "pause"}
        onOpenChange={(open) => setConfirming(open ? "pause" : null)}
        title={`Pausar a parceria com ${storeName}?`}
        description="Enquanto estiver pausada, os descontos dessa parceria somem do catálogo e do balcão. Eles voltam quando a parceria for retomada."
        confirmLabel="Pausar parceria"
        pending={pending}
        onConfirm={() => send("pause")}
      >
        {failure}
      </ConfirmDialog>
    </div>
  );
}
