"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { brand } from "@/shared/config/brand";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { PasswordField } from "@/shared/ui/password-field";
import { TextField } from "@/shared/ui/text-field";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US2.1 — email or CPF, password, "Lembrar acesso" (manual § Login: 48px fields, eye toggle). */
export function LoginForm({ action, next }: { action: Action; next: string | null }) {
  const [state, submit, pending] = useActionState(action, null);
  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormError
        state={state}
        title="Não foi possível entrar"
        details={
          state && !state.success && state.error.code !== "UNAUTHENTICATED" ? undefined : (
          <>
            <p>O e-mail, o CPF ou a senha não conferem com uma conta ativa. Por segurança, não dizemos qual dos dois está errado.</p>
            <ul className="list-disc pl-5">
              <li>Confira se a tecla Caps Lock está ligada e se o e-mail está sem espaços.</li>
              <li>Esqueceu a senha? Use o link Esqueci minha senha, logo abaixo do campo.</li>
              <li>Depois de várias tentativas seguidas, o acesso fica bloqueado por alguns minutos.</li>
              <li>Ainda não ativou a conta? Use o código que a escola entregou, em Ativar com código.</li>
            </ul>
          </>
          )
        }
      />
      <TextField
        name="identifier"
        label="E-mail ou CPF"
        size="lg"
        autoComplete="username"
        autoFocus
        spellCheck="false"
        leadingIcon={<Mail />}
        errors={fieldErrors(state, "identifier")}
      />
      <PasswordField name="password" label="Senha" errors={fieldErrors(state, "password")} />
      <div className="flex items-center justify-between gap-3">
        <Checkbox name="remember" value="on" defaultSelected>
          Lembrar acesso
        </Checkbox>
        <Link href="/esqueci-senha" className="text-sm font-medium text-brand-text">
          Esqueci minha senha
        </Link>
      </div>
      <Button type="submit" size="lg" block loading={pending}>
        Entrar no {brand.name}
      </Button>
    </Form>
  );
}
