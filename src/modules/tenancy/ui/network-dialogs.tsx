"use client";

import { MailX, Pencil, UserMinus, UserPlus } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { ManagerScope } from "../domain/manager";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** One dialog, one action: hidden ids, the fields as children, a toast when it works. The server re-checks everything. */
export function ActionDialog({ trigger, title, description, icon, tone, submitLabel, variant = "primary", ids, action, successMessage, children }: {
  trigger: ReactNode;
  title: string;
  description?: string;
  icon: ReactNode;
  tone: "brand" | "danger";
  submitLabel: string;
  variant?: "primary" | "danger";
  ids: Record<string, string>;
  action: Action;
  successMessage: string;
  children: (state: FormState) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success(successMessage);
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="secondary" size="sm" onPress={() => setOpen(true)}>
        {trigger}
      </Button>
      <Modal isOpen={open} onOpenChange={setOpen} title={title} description={description} icon={icon} tone={tone} dismissable={!pending && tone !== "danger"}>
        <form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
          {Object.entries(ids).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <FormError state={state} />
          {children(state)}
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>
              Voltar
            </Button>
            <Button type="submit" variant={variant} loading={pending}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

const reasonField = (state: FormState) => (
  <TextareaField name="reason" label="Motivo — fica no histórico de auditoria" rows={3} description="Mínimo 10 caracteres." maxLength={500} errors={fieldErrors(state, "reason")} />
);

export function RenameNetworkDialog({ networkId, name, action }: { networkId: string; name: string; action: Action }) {
  return (
    <ActionDialog
      trigger={<><Pencil aria-hidden />Renomear</>}
      title="Renomear a rede"
      description="O identificador não muda."
      icon={<Pencil />}
      tone="brand"
      submitLabel="Salvar nome"
      ids={{ networkId }}
      action={action}
      successMessage="Nome da rede atualizado."
    >
      {(state) => (
        <>
          <TextField name="name" label="Novo nome" defaultValue={name} autoComplete="off" isRequired errors={fieldErrors(state, "name")} />
          {reasonField(state)}
        </>
      )}
    </ActionDialog>
  );
}

const personFields = (state: FormState) => (
  <>
    <TextField name="adminName" label="Nome completo" autoComplete="off" isRequired errors={fieldErrors(state, "adminName")} />
    <TextField name="adminEmail" type="email" label="E-mail" autoComplete="off" spellCheck="false" isRequired errors={fieldErrors(state, "adminEmail")} />
  </>
);

export function AddNetworkAdminDialog({ networkId, action }: { networkId: string; action: Action }) {
  return (
    <ActionDialog
      trigger={<><UserPlus aria-hidden />Adicionar administrador</>}
      title="Adicionar administrador"
      description="Quem já tem conta recebe um e-mail e só tem o acesso depois de aceitar. Os outros recebem o convite para criar a conta."
      icon={<UserPlus />}
      tone="brand"
      submitLabel="Adicionar"
      ids={{ networkId }}
      action={action}
      successMessage="Convite enviado por e-mail."
    >
      {personFields}
    </ActionDialog>
  );
}

export function RemoveNetworkAdminDialog({ networkId, accountId, fullName, action }: { networkId: string; accountId: string; fullName: string; action: Action }) {
  return (
    <ActionDialog
      trigger="Remover"
      title="Remover administrador"
      description={`${fullName} perde o acesso à rede. A conta continua existindo.`}
      icon={<UserMinus />}
      tone="danger"
      variant="danger"
      submitLabel="Remover acesso"
      ids={{ networkId, accountId }}
      action={action}
      successMessage="Acesso removido."
    >
      {reasonField}
    </ActionDialog>
  );
}

/** D165 — the same form for an institution's coordination and for a store's owner. */
export function AddManagerDialog({ scope, scopeId, title, action }: { scope: ManagerScope; scopeId: string; title: string; action: Action }) {
  return (
    <ActionDialog
      trigger={<><UserPlus aria-hidden />{title}</>}
      title={title}
      description="Quem já tem conta recebe um e-mail e só tem o acesso depois de aceitar. Os outros recebem o convite para criar a conta."
      icon={<UserPlus />}
      tone="brand"
      submitLabel="Adicionar"
      ids={{ scope, scopeId }}
      action={action}
      successMessage="Convite enviado por e-mail."
    >
      {personFields}
    </ActionDialog>
  );
}

/** D175 — withdraws an invitation (or the invite of an account never activated). No reason is asked. */
export function CancelInviteDialog({ scope, scopeId, accountId, fullName, action }: { scope: ManagerScope | "network"; scopeId: string; accountId: string; fullName: string; action: Action }) {
  return (
    <ActionDialog
      trigger="Cancelar convite"
      title="Cancelar convite"
      description={`${fullName} não vai receber esse acesso e o convite deixa de valer.`}
      icon={<MailX />}
      tone="danger"
      variant="danger"
      submitLabel="Cancelar convite"
      ids={{ scope, scopeId, accountId }}
      action={action}
      successMessage="Convite cancelado."
    >
      {() => null}
    </ActionDialog>
  );
}
