"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { PasswordField } from "@/shared/ui/password-field";
import { PASSWORD_MIN } from "../domain/credentials";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * New password (+ confirmation). Used by the invite (with the terms checkbox, US2.2), the reset link
 * (US2.4) and the in-profile change (with the current password, US2.5).
 */
export function NewPasswordForm({ action, submitLabel, withTerms = false, withCurrent = false, errorExtra, successMessage }: {
  action: Action;
  submitLabel: string;
  withTerms?: boolean;
  withCurrent?: boolean;
  errorExtra?: ReactNode;
  /** Shown when the action succeeds without redirecting (in-profile change). */
  successMessage?: string;
}) {
  const [state, submit, pending] = useActionState(action, null);
  const help = `Pelo menos ${PASSWORD_MIN} caracteres, misturando letras e números.`;
  return (
    <Form action={submit} className="flex flex-col gap-4">
      {state?.success && successMessage ? <Alert tone="success" title={successMessage} /> : null}
      <FormError state={state}>{errorExtra}</FormError>
      {withCurrent ? <PasswordField name="currentPassword" label="Senha atual" errors={fieldErrors(state, "currentPassword")} /> : null}
      <PasswordField name="password" label="Nova senha" autoComplete="new-password" description={help} errors={fieldErrors(state, "password")} />
      <PasswordField name="passwordConfirm" label="Repita a nova senha" autoComplete="new-password" errors={fieldErrors(state, "passwordConfirm")} />
      {withTerms ? (
        <div className="flex flex-col gap-1">
          <Checkbox name="acceptTerms" value="on" aria-describedby="terms-link">
            Li e aceito os Termos de Uso e a Política de Privacidade
          </Checkbox>
          <Link id="terms-link" href="/termos?origem=cadastro" target="_blank" className="inline-flex min-h-11 items-center font-semibold text-brand-text">
            Ler os Termos de Uso e a Política de Privacidade (abre em nova aba)
          </Link>
          {fieldErrors(state, "acceptTerms")?.map((e) => (
            <p key={e} className="text-[13px] text-denied">
              {e}
            </p>
          ))}
        </div>
      ) : null}
      <Button type="submit" size="lg" block loading={pending}>
        {submitLabel}
      </Button>
    </Form>
  );
}
