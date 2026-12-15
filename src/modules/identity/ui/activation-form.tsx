"use client";

import { Mail } from "lucide-react";
import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { MaskedField } from "@/shared/ui/masked-field";
import { TextField } from "@/shared/ui/text-field";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US2.3 — printed code + CPF + birth date + the email that will receive the confirmation link. */
export function ActivationForm({ action }: { action: Action }) {
  // Remounting is the reset: useActionState has no way to clear its own state.
  const [attempt, setAttempt] = useState(0);
  return <ActivationFields key={attempt} action={action} onRestart={() => setAttempt((n) => n + 1)} />;
}

function ActivationFields({ action, onRestart }: { action: Action; onRestart: () => void }) {
  const [state, submit, pending] = useActionState(action, null);
  if (state?.success) {
    const { maskedEmail } = state.data as { maskedEmail: string };
    return (
      <Alert
        tone="success"
        title="Falta só confirmar seu e-mail"
        details={<p>Não chegou? Confira a caixa de spam e a lixeira. Se o e-mail estiver errado, use o botão Usar outro e-mail e tente de novo.</p>}
        action={
          <Button variant="secondary" size="sm" onPress={onRestart}>
            Usar outro e-mail
          </Button>
        }
      >
        Enviamos um link para <strong>{maskedEmail}</strong>. Abra o e-mail neste aparelho e toque em Continuar. O link vale por 30 minutos.
      </Alert>
    );
  }
  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      <FormError state={state} title="Não foi possível ativar" />
      <MaskedField mask="activationCode" name="code" label="Código de ativação" size="lg" autoFocus placeholder="XXXX-XXXX" description="Está no papel que a escola entregou." errors={fieldErrors(state, "code")} />
      <MaskedField mask="cpf" name="cpf" label="CPF" size="lg" autoComplete="off" placeholder="000.000.000-00" errors={fieldErrors(state, "cpf")} />
      <MaskedField mask="date" name="birthDate" label="Data de nascimento" size="lg" autoComplete="bday" placeholder="dd/mm/aaaa" errors={fieldErrors(state, "birthDate")} />
      <TextField name="email" type="email" label="Seu e-mail" size="lg" autoComplete="email" spellCheck="false" leadingIcon={<Mail />} description="Vamos mandar um link para confirmar que o e-mail é seu." errors={fieldErrors(state, "email")} />
      <Button type="submit" size="lg" block loading={pending}>
        Ativar carteirinha
      </Button>
    </Form>
  );
}
