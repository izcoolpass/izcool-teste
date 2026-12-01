"use client";

import { Clock, WifiOff } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { TextField } from "@/shared/ui/text-field";
import type { OfflineSnapshot } from "../application/offline";
import { OFFLINE_MAX_PENDING } from "../domain/offline";
import { OfflineFound } from "./offline-found";
import { canRegister, formatTimeLeft, lookupOffline, type OfflineLookup, type PendingUse, timeLeftMs } from "./offline-logic";
import { OfflinePendingList } from "./offline-pending-list";
import type { NewUse } from "./use-offline-counter";

const MESSAGE = {
  needs_internet: "O CPF só funciona com internet. Digite o código da carteirinha.",
  invalid: "Digite o código da carteirinha, como KNN-7F4K2.",
  not_found: "Código não está na lista offline.",
} as const;

/** The counter without internet (D156): banner, limits, the lookup by code and the pending list. Every decision waits for the server. */
export function OfflinePanel({ snapshot, pending, now, onRegister }: { snapshot: OfflineSnapshot; pending: PendingUse[]; now: number; onRegister: (use: NewUse) => Promise<boolean> }) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<OfflineLookup | null>(null);
  const allowed = canRegister(snapshot, pending.length, now);
  const today = new Date(now).toLocaleDateString("sv-SE");
  const back = () => {
    setResult(null);
    setValue("");
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-6">
      <Alert tone="warning" title="Sem internet: modo offline">
        Só o código da carteirinha funciona e não há foto para conferir. Os usos ficam pendentes até a internet voltar.
      </Alert>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-md text-muted-foreground">
        <span className="flex items-center gap-1.5"><WifiOff aria-hidden className="size-4" />Pendentes: {pending.length} de {OFFLINE_MAX_PENDING}</span>
        <span className="flex items-center gap-1.5"><Clock aria-hidden className="size-4" />Lista vale por mais {formatTimeLeft(timeLeftMs(snapshot, now))}</span>
      </p>
      {allowed ? null : <Alert tone="danger" title="Conecte-se à internet para continuar">O limite offline foi atingido ou a lista venceu.</Alert>}
      {result?.kind === "found" ? (
        <OfflineFound key={result.code} code={result.code} member={result.member} offers={result.offers} today={today} canRegister={allowed} onRegister={onRegister} onBack={back} />
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setResult(await lookupOffline(snapshot, value));
          }}
          className="flex flex-col gap-4"
        >
          <h1 className="text-headline-md">Validar carteirinha</h1>
          <TextField name="input" label="Código da carteirinha" size="lg" value={value} onChange={setValue} autoComplete="off" spellCheck="false" autoFocus placeholder="KNN-7F4K2" inputClassName="text-center text-xl tracking-wider" />
          {result ? <p role="alert" className="text-body-md font-semibold text-denied">{MESSAGE[result.kind]}</p> : null}
          <Button type="submit" size="lg" block isDisabled={value.trim() === ""}>Consultar</Button>
        </form>
      )}
      <OfflinePendingList pending={pending} offers={snapshot.offers} />
    </div>
  );
}
