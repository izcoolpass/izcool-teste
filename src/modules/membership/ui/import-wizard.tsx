"use client";

import { Download } from "lucide-react";
import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/shared/ui/alert";
import type { Route } from "next";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card } from "@/shared/ui/card";
import { DropZone } from "@/shared/ui/drop-zone";
import { ProgressBar, Steps } from "@/shared/ui/feedback";
import { FormError } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import { Radio, RadioGroup } from "@/shared/ui/radio";
import { Switch } from "@/shared/ui/switch";
import type { ClientTerms } from "@/shared/domain/client-terms";
import type { Result } from "@/shared/kernel/result";
import type { ImportSummary } from "../application/imports";
import { MAX_IMPORT_BYTES } from "../domain/csv";
import type { RegistrableKind } from "../domain/member";
import { ImportSummaryView } from "./import-summary";

export type ImportState = Result<{ phase: "preview"; summary: ImportSummary; token: string | null } | { phase: "applied"; summary: ImportSummary; jobId: string }> | null;
type Action = (state: ImportState, data: FormData) => Promise<ImportState>;

const STEPS = [{ label: "Arquivo" }, { label: "Prévia" }, { label: "Importação" }] as const;

/**
 * US3.3 (Stitch 12): file → mandatory preview → apply. Changing the file or the mode discards the
 * preview; the server also refuses an apply whose token does not match this exact file.
 */
export function ImportWizard({ kind, action, templateHref, suspendedHref, listHref, terms: t }: { kind: RegistrableKind; action: Action; templateHref: string; suspendedHref: string; listHref: Route; terms: ClientTerms }) {
  const [state, submit, pending] = useActionState(action, null);
  const [stale, setStale] = useState<ImportState>(null);
  const [mode, setMode] = useState("upsert");
  const [updateSuspended, setUpdateSuspended] = useState(false);
  // Kept here, not only in the input: React resets a form after an action, and the apply step
  // must resend the very file that was previewed.
  const [file, setFile] = useState<File | null>(null);
  const current = state !== stale ? state : null;
  const done = current?.success ? current.data : null;
  const discard = () => setStale(state);
  // The "Importação concluída" alert covers a clean run; a partial one also gets a warning toast.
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
      <Steps steps={STEPS} current={done ? (done.phase === "applied" ? 2 : 1) : 0} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="intent" value={done?.phase === "preview" && done.token ? "apply" : "preview"} />
      {done?.phase === "preview" && done.token ? <input type="hidden" name="token" value={done.token} /> : null}
      <Card>
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[60ch] text-body-md text-muted-foreground">
              Salve a planilha como CSV. Células vazias não apagam dados que já existem. O CPF de cada linha identifica a pessoa.
            </p>
            <a href={templateHref} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-text" download>
              <Download aria-hidden className="size-4" />
              Baixar modelo
            </a>
          </div>
          {kind === "student" ? (
            <RadioGroup name="mode" label="Como importar" value={mode} onChange={(v) => { setMode(v); discard(); }}>
              <Radio value="upsert">Atualizar e incluir: cria quem é novo e atualiza quem já existe. Ninguém é suspenso.</Radio>
              <Radio value="full_sync">Sincronização total: além disso, suspende os {t.students} ativos que não estão na planilha.</Radio>
            </RadioGroup>
          ) : (
            <input type="hidden" name="mode" value="upsert" />
          )}
          {kind === "student" ? <p className="text-label-sm font-normal text-muted-foreground">A importação só adiciona responsáveis; para remover, use a ficha do {t.student}. As colunas de responsável são opcionais e valem só para menores de 18 anos.</p> : null}
          <div className="flex flex-col gap-1">
            <Switch name="updateSuspended" isSelected={updateSuspended} onChange={(v) => { setUpdateSuspended(v); discard(); }}>
              Atualizar os dados de cadastros suspensos (sem reativar)
            </Switch>
            <p className="text-label-sm font-normal text-muted-foreground">
              Desligado, quem está suspenso é ignorado. Ligado, curso, turma e contatos são atualizados, mas a pessoa continua suspensa. Reativar é sempre manual, na ficha.
            </p>
          </div>
          <DropZone name="file" accept={[".csv", "text/csv", "application/vnd.ms-excel", "text/plain"]} maxBytes={MAX_IMPORT_BYTES}
            title="Escolher arquivo CSV" hint="ou arraste aqui · até 2 MB" formatError="Envie a planilha salva como CSV." onFile={(f) => { setFile(f); discard(); }} />
        </div>
      </Card>
      <FormError state={current} title="Não foi possível ler a planilha" />
      {done ? <ImportSummaryView summary={done.summary} kind={kind} terms={t} applied={done.phase === "applied"} suspendedHref={suspendedHref} /> : null}
      {done?.phase === "applied" ? (
        <Alert
          tone="success"
          title="Importação concluída"
          action={
            <>
              <ButtonLink href="/escola/codigos" variant="secondary" size="sm">Gerar códigos de ativação</ButtonLink>
              <ButtonLink href={listHref} variant="ghost" size="sm">Ver a lista</ButtonLink>
            </>
          }
        >
          A importação ficou registrada no histórico e na auditoria da {t.org}.</Alert>
      ) : (
        <div className="flex flex-col gap-3">
          {pending && done?.phase === "preview" && done.token ? (
            <div className="flex flex-col gap-2">
              <ProgressBar label="Importando a planilha" />
              <p className="text-label-sm text-muted-foreground">Importando. Não feche esta página.</p>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" size="lg" loading={pending} variant={done?.phase === "preview" && done.token ? "primary" : "secondary"}>
            {done?.phase === "preview" && done.token ? "Importar agora" : done?.phase === "preview" ? "Gerar a prévia de novo" : "Gerar prévia"}
          </Button>
          </div>
        </div>
      )}
    </form>
  );
}
