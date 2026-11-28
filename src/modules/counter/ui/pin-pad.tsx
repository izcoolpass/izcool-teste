"use client";

import { Delete, LockKeyhole } from "lucide-react";
import { useActionState, useRef, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { DemoPinNote } from "./demo-cases";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * US8.1 — the attendant's 4-digit PIN, typed on big keys. It is sent as soon as the fourth digit
 * lands; the PIN lives only in this component's state and in that one request, never in the URL.
 */
export function PinPad({ action, demo = false, footer }: { action: Action; demo?: boolean; footer?: ReactNode }) {
  const [state, submit, pending] = useActionState(action, null);
  const [, startTransition] = useTransition();
  const [pin, setPin] = useState("");
  const form = useRef<HTMLFormElement>(null);

  const send = (value: string) => {
    const data = new FormData();
    data.set("pin", value);
    startTransition(() => submit(data));
    setPin("");
  };
  const press = (digit: string) => {
    if (pending) return;
    const next = (pin + digit).slice(0, 4);
    if (next.length === 4) send(next);
    else setPin(next);
  };
  const error = fieldErrors(state, "pin")?.[0];

  return (
    <form ref={form} onSubmit={(e) => e.preventDefault()} className="mx-auto flex w-full max-w-xs flex-col items-center gap-6 px-4 py-10">
      <span aria-hidden className="grid size-14 place-items-center rounded-full bg-brand-soft text-brand-soft-foreground [&_svg]:size-7">
        <LockKeyhole />
      </span>
      <div className="text-center">
        <h1 className="text-headline-md">Abrir turno</h1>
        <p className="mt-1 text-body-md text-muted-foreground">Digite o seu PIN de 4 números.</p>
      </div>
      <p aria-live="polite" aria-label={`${pin.length} de 4 números digitados`} className="flex h-8 items-center gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} aria-hidden className={`size-4 rounded-full border-2 ${i < pin.length ? "border-brand bg-brand" : "border-border-strong"}`} />
        ))}
      </p>
      {demo ? <DemoPinNote /> : null}
      <FormError state={state} title="Não foi possível abrir o turno" />
      {error && state?.success === false && state.error.code !== "RATE_LIMITED" ? <p role="alert" className="text-body-md text-denied">{error}</p> : null}
      <div className="grid w-full grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <Button key={k} variant="secondary" className="h-16 text-2xl" isDisabled={pending} onPress={() => press(k)} aria-label={k}>{k}</Button>
        ))}
        <span aria-hidden />
        <Button variant="secondary" className="h-16 text-2xl" isDisabled={pending} onPress={() => press("0")} aria-label="0">0</Button>
        <Button variant="ghost" className="h-16" isDisabled={pending || pin === ""} onPress={() => setPin(pin.slice(0, -1))} aria-label="Apagar o último número"><Delete aria-hidden /></Button>
      </div>
      <label className="sr-only" htmlFor="pin-teclado">PIN pelo teclado</label>
      <input
        id="pin-teclado" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={pending} className="sr-only"
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
          if (digits.length === 4) send(digits);
          else setPin(digits);
        }}
      />
      {footer}
    </form>
  );
}
