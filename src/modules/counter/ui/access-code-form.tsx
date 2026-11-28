"use client";

import { KeyRound } from "lucide-react";
import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Shows what is typed as `XXXX-XXXX`; the server accepts any case, with or without the dash. */
const mask = (value: string) => {
  const letters = value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
};

/**
 * D139 — "Digite o seu código de atendente": the personal code that releases this device. It is sent
 * once, in the request body, and never stored in the browser; the answer opens the shift.
 */
export function AccessCodeForm({ action, footer }: { action: Action; footer?: ReactNode }) {
  const [state, submit, pending] = useActionState(action, null);
  const [, startTransition] = useTransition();
  const [value, setValue] = useState("");
  return (
    <form onSubmit={keepFormSubmit(submit, startTransition)} className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-10">
      <div className="flex items-center gap-3 text-center sm:block">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-soft-foreground sm:mx-auto sm:mb-3 [&_svg]:size-7">
          <KeyRound />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-headline-md">Entrar no balcão</h1>
          <p className="mt-1 text-body-md text-muted-foreground">Digite o seu código de atendente. Quem cuida da loja gera o código para você.</p>
        </div>
      </div>
      <FormError state={state} title="Não foi possível entrar" />
      <TextField
        name="code" label="Código de atendente" size="lg" value={value} onChange={(v) => setValue(mask(v))} autoComplete="off" spellCheck="false" autoFocus
        placeholder="XXXX-XXXX" errors={fieldErrors(state, "code")} inputClassName="text-center text-xl tracking-widest uppercase"
      />
      <Button type="submit" size="lg" block loading={pending} isDisabled={value.replace("-", "").length < 8}>Entrar</Button>
      {footer}
    </form>
  );
}
