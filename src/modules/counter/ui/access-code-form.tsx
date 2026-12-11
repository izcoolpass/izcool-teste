"use client";

import { CircleHelp, KeyRound } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";
import { linkRefusalOf, type LinkRefusal } from "../domain/link-refusal";
import { CounterPanel, GuideBox } from "./counter-panel";
import { RefusalAlert, RefusalNotice } from "./refusal-alert";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Shows what is typed as `XXXX-XXXX`; the server accepts any case, with or without the dash. */
const mask = (value: string) => {
  const letters = value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
};

/**
 * D159 — "Digite o código da loja": the store's code releases THIS device once; then each attendant opens the shift
 * with their own PIN. `notice` says why a known device has to be released again. The code is sent once, in the
 * request body, and never stored in the browser.
 */
export function AccessCodeForm({ action, notice = null }: { action: Action; notice?: LinkRefusal | null }) {
  const [state, submit, pending] = useActionState(action, null);
  const [, startTransition] = useTransition();
  const [value, setValue] = useState("");
  return (
    <CounterPanel
      icon={<KeyRound />}
      title="Liberar este aparelho"
      intro={<p>Digite o código da loja para usar o balcão neste computador ou celular.</p>}
      aside={
        <GuideBox icon={<CircleHelp aria-hidden />} title="Onde consigo o código?">
          <p>Peça o código da loja ao responsável da loja. Ele aparece em Atendentes, no painel da loja. Você só digita este código uma vez neste aparelho.</p>
          <p>Depois, cada atendente abre o turno com o próprio PIN.</p>
        </GuideBox>
      }
    >
      <form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-5">
        {state ? <RefusalAlert state={state} title="Não foi possível liberar o aparelho" /> : notice ? <RefusalNotice refusal={notice} /> : null}
        <TextField
          name="code" label="Código da loja" size="lg" value={value} onChange={(v) => setValue(mask(v))} autoComplete="off" spellCheck="false" autoFocus
          placeholder="XXXX-XXXX" errors={linkRefusalOf(state) ? undefined : fieldErrors(state, "code")} inputClassName="text-center text-xl tracking-widest uppercase"
        />
        <Button type="submit" size="lg" block loading={pending} isDisabled={value.replace("-", "").length < 8}>Liberar aparelho</Button>
      </form>
    </CounterPanel>
  );
}
