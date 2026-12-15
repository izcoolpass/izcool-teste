"use client";

import { Delete, LockKeyhole } from "lucide-react";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { fieldErrors, type FormState } from "@/shared/ui/form-status";
import { linkRefusalOf } from "../domain/link-refusal";
import { CounterPanel } from "./counter-panel";
import { DemoPinNote } from "./demo-cases";
import { RefusalAlert } from "./refusal-alert";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
/** From this many wrong PINs in a row on, the pad sends the person to whoever manages the PINs. It never locks by itself (D162). */
const ASK_OWNER_AFTER = 5;
const KEY = "h-16 text-2xl lg:h-20 lg:text-3xl";

/**
 * US8.1 — the attendant's 4-digit PIN, typed on big keys. It is sent as soon as the fourth digit
 * lands; the PIN lives only in this component's state and in that one request, never in the URL.
 * D159: every refusal says what happened and what to do (tries left, locked until when).
 * D162: the number keys of a physical keyboard work right away, with nothing to focus first.
 */
export function PinPad({ action, demo = false }: { action: Action; demo?: boolean }) {
  const [wrong, setWrong] = useState(0);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result && !result.success && result.error.code === "FORBIDDEN" && result.error.fields?.pin) setWrong((n) => n + 1);
    return result;
  }, null);
  const [, startTransition] = useTransition();
  const [pin, setPin] = useState("");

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
  // No dependency list on purpose: the handler must see the digits typed so far.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target instanceof Element && e.target.closest("input, textarea, [role=dialog]"))) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace" && !pending) setPin((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // A typed refusal is explained by its alert; a plain field error (e.g. the owner's counter) shows under the dots.
  const error = linkRefusalOf(state) ? undefined : fieldErrors(state, "pin")?.[0];

  return (
    <CounterPanel
      icon={<LockKeyhole />}
      title="Abrir turno"
      intro={
        <>
          <p>Digite o seu PIN de 4 números.</p>
          <p>Cada atendente usa o próprio PIN.</p>
        </>
      }
    >
      <form onSubmit={(e) => e.preventDefault()} className="mx-auto flex w-full max-w-xs flex-col items-center gap-6 lg:max-w-sm">
        <p aria-live="polite" aria-label={`${pin.length} de 4 números digitados`} className="flex h-8 items-center gap-3">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} aria-hidden className={`size-4 rounded-full border-2 ${i < pin.length ? "border-brand bg-brand" : "border-border-strong"}`} />
          ))}
        </p>
        {demo ? <DemoPinNote /> : null}
        {state?.success === false ? (
          <div className="w-full">
            <RefusalAlert state={state} title="Não foi possível abrir o turno" />
          </div>
        ) : null}
        {error && state?.success === false && state.error.code !== "RATE_LIMITED" ? <p role="alert" className="text-body-md text-denied">{error}</p> : null}
        {wrong >= ASK_OWNER_AFTER && state?.success === false ? (
          <Alert tone="info" title="Confira o seu PIN com o responsável da loja" className="w-full">
            Foram {wrong} PINs incorretos. O responsável da loja pode trocar o seu PIN em Atendentes.
          </Alert>
        ) : null}
        <div className="grid w-full grid-cols-3 gap-3">
          {KEYS.map((k) => (
            <Button key={k} variant="secondary" className={KEY} isDisabled={pending} onPress={() => press(k)} aria-label={k}>{k}</Button>
          ))}
          <span aria-hidden />
          <Button variant="secondary" className={KEY} isDisabled={pending} onPress={() => press("0")} aria-label="0">0</Button>
          <Button variant="ghost" className={KEY} isDisabled={pending || pin === ""} onPress={() => setPin(pin.slice(0, -1))} aria-label="Apagar o último número"><Delete aria-hidden /></Button>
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
      </form>
    </CounterPanel>
  );
}
