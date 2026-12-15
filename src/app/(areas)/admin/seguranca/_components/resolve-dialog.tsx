"use client";

import { ShieldCheck } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/shared/ui/button";
import type { ButtonVariantProps } from "@/shared/ui/button-variants";
import { fieldErrors, FormError, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { resolveSecurityEventsAction } from "../actions";

/**
 * "Marcar como verificado": the team already looked, so the counters can go back to normal. The reason
 * ("o que foi conferido") stays in the audit trail with the author. A new occurrence opens a new event.
 */
export function ResolveDialog({ scope, eventId, triggerLabel, title, description, variant = "secondary" }: {
  scope: "one" | "critical";
  eventId?: string;
  triggerLabel: string;
  title: string;
  description: string;
  variant?: ButtonVariantProps["variant"];
}) {
  const [open, setOpen] = useState(false);
  // An error from an earlier attempt is not shown again when the dialog reopens.
  const [staleState, setStaleState] = useState<FormState>(null);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await resolveSecurityEventsAction(previous, data);
    if (result?.success) {
      setOpen(false);
      const { resolved } = result.data as { resolved: number };
      toast.success(resolved === 1 ? "1 evento verificado." : `${resolved} eventos verificados.`);
    }
    return result;
  }, null);

  return (
    <>
      <Button variant={variant} size="sm" onPress={() => { setStaleState(state); setOpen(true); }}>
        <ShieldCheck aria-hidden />
        {triggerLabel}
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title={title} description={description} icon={<ShieldCheck />} dismissable={!pending}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          <input type="hidden" name="scope" value={scope} />
          {eventId ? <input type="hidden" name="eventId" value={eventId} /> : null}
          <FormError state={state === staleState ? null : state} />
          <TextareaField name="reason" label="O que foi conferido — fica no histórico de auditoria" rows={3} description="Mínimo 10 caracteres." maxLength={300} errors={fieldErrors(state, "reason")} />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" loading={pending}>
              Marcar como verificado
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
