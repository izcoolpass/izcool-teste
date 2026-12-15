"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Button } from "./button";
import type { ButtonVariantProps } from "./button-variants";
import { FormError, fieldErrors, type FormState } from "./form-status";
import { keepFormSubmit } from "./keep-form";
import { Modal } from "./modal";
import { SelectField, type SelectOption } from "./select-field";
import { TextareaField } from "./textarea-field";
import { resolveChoice, type StatusChoice } from "./status-choice";
import { toast } from "./toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * "Change status, with a reason that stays in the audit trail" (Stitch 4 pause modal). Hidden
 * fields identify the target; the server re-authorizes and re-validates everything.
 */
export function StatusReasonDialog({ triggerLabel, triggerVariant = "secondary", title, description, icon, statuses, fields, action, successMessage, choices, irreversibleWarning, warning }: {
  triggerLabel: string;
  triggerVariant?: ButtonVariantProps["variant"];
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  statuses: readonly SelectOption[];
  fields: Record<string, string>;
  action: Action;
  successMessage: string;
  /** Per-status confirm verb and severity; statuses not listed are reversible with a plain "Confirmar". */
  choices?: Readonly<Record<string, StatusChoice>>;
  /** Always shown: a consequence that applies to every choice. */
  warning?: ReactNode;
  /** Shown only while an irreversible choice is selected. */
  irreversibleWarning?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(statuses[0]?.value ?? "");
  const choice = resolveChoice(choices, selected);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success(successMessage);
    }
    return result;
  }, null);

  if (statuses.length === 0) return null;
  return (
    <>
      <Button variant={triggerVariant} size="sm" onPress={() => {
          setSelected(statuses[0]?.value ?? "");
          setOpen(true);
        }}>
        {triggerLabel}
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title={title} description={description} icon={icon} tone={choice.destructive ? "danger" : "brand"} dismissable={!pending && !choice.destructive}>
        <form id="status-reason-form" action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {warning}
          {choice.irreversible ? irreversibleWarning : null}
          <FormError state={state} />
          <SelectField name="status" label="Nova situação" options={statuses} value={selected} onChange={setSelected} errors={fieldErrors(state, "status")} />
          <TextareaField name="reason" label="Motivo — fica no histórico de auditoria" rows={3} description="Mínimo 3 caracteres." maxLength={280} errors={fieldErrors(state, "reason")} />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant={choice.destructive ? "danger" : "primary"} loading={pending}>
              {choice.confirmLabel}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
