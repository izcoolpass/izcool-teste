"use client";

import { ScanSearch, WifiOff } from "lucide-react";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { withNetworkGuard } from "@/shared/ui/network-guard";
import { useOnline } from "@/shared/ui/shell/online-status";
import { TextField } from "@/shared/ui/text-field";
import type { LookupCardView, LookupView } from "../application/counter";
import type { Method, UseResult } from "../application/ports";
import { parseCounterInput } from "../domain/identifier";
import { CardChooser } from "./card-chooser";
import { CardVerdict, type ConfirmAction } from "./card-verdict";
import { signalNetworkDown } from "./network-down";
import { DemoCases } from "./demo-cases";
import { FlippedScreen, NotFoundScreen, UsedScreen } from "./result-screens";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

type Phase =
  | { kind: "input" }
  | { kind: "result"; cards: LookupCardView[]; method: Method; picked: LookupCardView | null }
  | { kind: "used"; use: Extract<UseResult, { approved: true }>; card: LookupCardView }
  | { kind: "flipped"; use: Extract<UseResult, { approved: false }>; card: LookupCardView };

/** US8.2 — one field for a CPF or a member code. The answer is the server's verdict, never a CPF. */
const OFFLINE_MESSAGE = "Sem conexão. Confira a internet e tente de novo.";

function LookupForm({ action, onFound, demo }: { action: Action; onFound: (view: LookupView, method: Method) => void; demo: boolean }) {
  const online = useOnline();
  const [guarded] = useState(() => signalNetworkDown(withNetworkGuard(action, OFFLINE_MESSAGE)));
  const [state, submit, pending] = useActionState(guarded, null);
  const [, startTransition] = useTransition();
  const [value, setValue] = useState("");
  useEffect(() => {
    if (state?.success) onFound(state.data as LookupView, parseCounterInput(value)?.kind ?? "member_code");
    // The input is read once, when the answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form onSubmit={keepFormSubmit(submit, startTransition)} className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-10">
      <div className="flex items-center gap-3 text-center sm:block">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-soft-foreground sm:mx-auto sm:mb-3 [&_svg]:size-7">
          <ScanSearch />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-headline-md">Validar carteirinha</h1>
          <p className="mt-1 text-body-md text-muted-foreground">Digite o CPF ou o código da carteirinha.</p>
        </div>
      </div>
      <FormError state={state} title="Não foi possível consultar" />
      <TextField
        name="input" label="CPF ou código" size="lg" value={value} onChange={setValue} autoComplete="off" spellCheck="false" autoFocus
        placeholder="000.000.000-00 ou KNN-7F4K2" errors={fieldErrors(state, "input")} inputClassName="text-center text-xl tracking-wider"
      />
      {online ? null : (
        <p role="alert" className="flex items-center justify-center gap-2 text-body-md font-semibold text-denied">
          <WifiOff aria-hidden className="size-4" />
          {OFFLINE_MESSAGE}
        </p>
      )}
      <Button type="submit" size="lg" block loading={pending} isDisabled={value.trim() === "" || !online}>Consultar</Button>
      {demo ? <DemoCases onPick={setValue} /> : null}
    </form>
  );
}

/** Orchestrates the counter: lookup → verdict → confirm → done. State only; every decision is the server's. */
export function CounterScreen({ lookupAction, confirmAction, demo = false }: { lookupAction: Action; confirmAction: ConfirmAction; demo?: boolean }) {
  const [phase, setPhase] = useState<Phase>({ kind: "input" });
  const reset = () => setPhase({ kind: "input" });

  switch (phase.kind) {
    case "input":
      return <LookupForm action={lookupAction} demo={demo} onFound={(view, method) => setPhase({ kind: "result", cards: view.cards, method, picked: view.cards.length === 1 ? view.cards[0]! : null })} />;
    case "result": {
      if (phase.cards.length === 0) return <NotFoundScreen onBack={reset} />;
      const card = phase.picked;
      if (!card) return <CardChooser cards={phase.cards} onPick={(picked) => setPhase({ ...phase, picked })} onBack={reset} />;
      return (
        <CardVerdict
          key={card.memberId} card={card} method={phase.method} action={confirmAction} onBack={reset}
          onSwitch={phase.cards.length > 1 ? () => setPhase({ ...phase, picked: null }) : undefined}
          onResult={(use) => setPhase(use.approved ? { kind: "used", use, card } : { kind: "flipped", use, card })}
        />
      );
    }
    case "flipped":
      return <FlippedScreen use={phase.use} card={phase.card} onBack={reset} />;
    case "used":
      return <UsedScreen use={phase.use} card={phase.card} onNext={reset} />;
  }
}
