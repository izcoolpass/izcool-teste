"use client";

import { ArrowLeft } from "lucide-react";
import type { Route } from "next";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import type { Result } from "@/shared/kernel/result";
import { Button } from "@/shared/ui/button";
import { ProgressBar, Steps } from "@/shared/ui/feedback";
import { FormError, fieldErrors } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import type { ImportSummary } from "../application/imports";
import type { RegistrableKind } from "../domain/member";
import { ImportDone } from "./import-done";
import { ImportFileCard } from "./import-file-card";
import { ImportSummaryView } from "./import-summary";

export type ImportState = Result<{ phase: "preview"; summary: ImportSummary; token: string | null } | { phase: "applied"; summary: ImportSummary; jobId: string }> | null;
type Action = (state: ImportState, data: FormData) => Promise<ImportState>;

const STEPS = [{ label: "Arquivo" }, { label: "Revisão" }, { label: "Importação" }] as const;
const STEP_TITLE = ["Escolha a planilha", "Revise antes de importar", "Resultado da importação"] as const;

/**
 * US3.3 (Stitch 12): file → mandatory review → apply. Changing the file or the mode, or going back,
 * discards the review; the server also refuses an apply whose token does not match this exact file.
 */
export function ImportWizard({ kind, action, templateHref, suspendedHref, listHref, terms: t }: { kind: RegistrableKind; action: Action; templateHref: string; suspendedHref: string; listHref: Route; terms: ClientTerms }) {
  const [state, submit, pending] = useActionState(action, null);
  const [stale, setStale] = useState<ImportState>(null);
  const [mode, setMode] = useState("upsert");
  const [updateSuspended, setUpdateSuspended] = useState(false);
  // Kept here, not only in the input: the apply step must resend the very file that was reviewed.
  const [file, setFile] = useState<File | null>(null);
  const current = state !== stale ? state : null;
  const done = current?.success ? current.data : null;
  const step = done ? (done.phase === "applied" ? 2 : 1) : 0;
  const token = done?.phase === "preview" ? done.token : null;
  const discard = () => setStale(state);
  // The step title takes focus when the step changes, so keyboard and screen-reader users land on the new content.
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current !== step) title.current?.focus();
    shown.current = step;
  }, [step]);
  // The summary covers a clean run; a partial one also gets a warning toast.
  const failed = done?.phase === "applied" ? done.summary.failed : 0;
  useEffect(() => {
    if (failed > 0) toast.warning(failed === 1 ? "1 linha foi ignorada por erro." : `${failed} linhas foram ignoradas por erro.`);
  }, [failed, state]);
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (file) data.set("file", file);
    startTransition(() => submit(data));
  };

  return (
    <form onSubmit={send} className="flex flex-col gap-6">
      <Steps steps={STEPS} current={step} />
      <h2 ref={title} tabIndex={-1} className="text-title-md outline-none">{STEP_TITLE[step]}</h2>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="intent" value={token ? "apply" : "preview"} />
      {token ? <input type="hidden" name="token" value={token} /> : null}
      {/* Hidden, not unmounted, after step 1: the mode, the switch and the chosen file still go with the apply. */}
      <div hidden={step !== 0}>
        <ImportFileCard
          kind={kind} terms={t} templateHref={templateHref}
          mode={mode} onMode={(v) => { setMode(v); discard(); }}
          updateSuspended={updateSuspended} onUpdateSuspended={(v) => { setUpdateSuspended(v); discard(); }}
          onFile={(f) => { setFile(f); discard(); }} fileErrors={fieldErrors(current, "file")}
        />
      </div>
      <FormError state={current} title="Não foi possível ler a planilha" />
      {done?.phase === "preview" ? <ImportSummaryView summary={done.summary} kind={kind} terms={t} suspendedHref={suspendedHref} /> : null}
      {done?.phase === "applied" ? (
        <ImportDone summary={done.summary} kind={kind} listHref={listHref} onRestart={discard} terms={t} />
      ) : (
        <div className="flex flex-col gap-3">
          {pending && token ? (
            <div className="flex flex-col gap-2">
              <ProgressBar label="Importando a planilha" />
              <p className="text-label-sm text-muted-foreground">Importando. Não feche esta página.</p>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {step === 1 ? (
              <Button variant="secondary" size="lg" isDisabled={pending} onPress={discard}>
                <ArrowLeft aria-hidden />
                Voltar
              </Button>
            ) : null}
            {step === 0 || token ? (
              <Button type="submit" size="lg" loading={pending}>
                {token ? "Importar agora" : "Gerar revisão"}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </form>
  );
}
