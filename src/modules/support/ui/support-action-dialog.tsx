"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import type { ButtonVariantProps } from "@/shared/ui/button-variants";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { PasswordField } from "@/shared/ui/password-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";

export type SupportAction = (state: FormState, data: FormData) => Promise<FormState>;

export interface SupportActionDialogProps {
  triggerLabel: string;
  triggerIcon?: ReactNode;
  title: string;
  description?: ReactNode;
  icon: ReactNode;
  /** Plain-language consequence, always visible above the fields. */
  consequence: ReactNode;
  confirmLabel: string;
  successMessage: string;
  action: SupportAction;
  accountId: string;
  /** Destructive actions use the danger tone and are not dismissed by a stray click. */
  destructive?: boolean;
  /** Asks for the admin's own password (sensitive actions, D117). */
  requirePassword?: boolean;
  /** Extra fields (hidden values or the new e-mail), rendered before the reason. */
  children?: (state: FormState) => ReactNode;
}

/**
 * One confirmation dialog for every support action (D117): the consequence, the action's own fields,
 * the reason that goes to the audit trail and, when sensitive, the admin's password. The server
 * decides everything; this only collects and shows.
 */
export function SupportActionDialog({ triggerLabel, triggerIcon, title, description, icon, consequence, confirmLabel, successMessage, action, accountId, destructive = false, requirePassword = false, children }: SupportActionDialogProps) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success(successMessage);
    }
    return result;
  }, null);
  const variant: ButtonVariantProps["variant"] = destructive ? "danger-outline" : "secondary";

  return (
    <>
      <Button variant={variant} size="md" onPress={() => setOpen(true)}>
        {triggerIcon}
        {triggerLabel}
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title={title} description={description} icon={icon} tone={destructive ? "danger" : "brand"} dismissable={!pending && !destructive}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          <input type="hidden" name="accountId" value={accountId} />
          <Alert tone={destructive ? "warning" : "info"} title={destructive ? "Confira antes de confirmar" : "O que acontece"}>
            {consequence}
          </Alert>
          <FormError state={state} />
          {children?.(state)}
          <TextareaField name="reason" label="Motivo — fica no histórico de auditoria" rows={3} description="Entre 10 e 500 caracteres." maxLength={500} isRequired errors={fieldErrors(state, "reason")} />
          {requirePassword ? <PasswordField name="adminPassword" label="Sua senha" size="md" autoComplete="current-password" description="Confirme que é você." errors={fieldErrors(state, "adminPassword")} /> : null}
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant={destructive ? "danger" : "primary"} loading={pending}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
