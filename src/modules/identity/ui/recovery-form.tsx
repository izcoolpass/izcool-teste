"use client";

import { Mail } from "lucide-react";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { TextField } from "@/shared/ui/text-field";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US2.4 — the confirmation is identical whether or not the account exists. */
export function RecoveryForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, null);
  if (state?.success) {
    return (
      <Alert tone="success" title="Confira seu e-mail">
        Se houver uma conta com esses dados, enviamos um link para criar uma senha nova. Ele vale por 30 minutos. Não chegou? Veja a caixa de spam.
      </Alert>
    );
  }
  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      <FormError state={state} />
      <TextField name="identifier" label="E-mail ou CPF" size="lg" autoComplete="username" autoFocus spellCheck="false" leadingIcon={<Mail />} errors={fieldErrors(state, "identifier")} />
      <Button type="submit" size="lg" block loading={pending}>
        Enviar link
      </Button>
    </Form>
  );
}
