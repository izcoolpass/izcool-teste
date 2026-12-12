"use client";

import { Send } from "lucide-react";
import { useActionState, useRef, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { TextField } from "@/shared/ui/text-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D161 — "Encerrar a conta" for an account with a role: who to contact and why, sent only after a
 * confirmation. The action revalidates the page, which then shows when the request went out.
 */
export function AccountClosureForm({ name, email, again, action }: { name: string; email: string; again: boolean; action: Action }) {
  const form = useRef<HTMLFormElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    setConfirming(false);
    if (result?.success) toast.success("Pedido enviado. A equipe da izcool vai entrar em contato.");
    return result;
  }, null);
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);

  return (
    <form ref={form} onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-4">
      <FormError state={state} title="Não foi possível enviar o pedido" />
      <TextField name="contactName" label="Nome para contato" defaultValue={name} autoComplete="name" maxLength={100} errors={err("contactName")} />
      <TextField name="contactEmail" type="email" label="E-mail para contato" defaultValue={email} autoComplete="email" maxLength={160} errors={err("contactEmail")} />
      <MaskedField mask="phone" name="contactPhone" label="Telefone com DDD" optional autoComplete="tel" errors={err("contactPhone")} />
      <TextField name="bestTime" label="Melhor horário para falar com você" optional description="Por exemplo: dias úteis, depois das 14h." maxLength={200} errors={err("bestTime")} />
      <TextareaField name="message" label="Por que você quer encerrar a conta" description="De 10 a 1000 caracteres." rows={4} maxLength={1000} errors={err("message")} />
      <Button variant="danger-outline" onPress={() => setConfirming(true)} isDisabled={pending} className="self-start">
        <Send aria-hidden />
        {again ? "Enviar de novo" : "Enviar pedido de encerramento"}
      </Button>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Enviar o pedido de encerramento?"
        description="A sua conta continua ativa até a equipe da izcool falar com você."
        confirmLabel="Enviar pedido"
        pending={pending}
        onConfirm={() => form.current?.requestSubmit()}
      >
        <p className="text-body-md">
          O pedido vai por e-mail para a equipe da izcool, com a identificação da sua conta e dos seus acessos. A equipe confere o contrato e os dados da instituição ou da loja e entra em contato pelo e-mail ou telefone informados antes de encerrar.
        </p>
      </ConfirmDialog>
    </form>
  );
}
