"use client";

import { useActionState, useEffect } from "react";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { toast } from "@/shared/ui/toast-store";
import { PAUSABLE_SOURCE_LABEL, PAUSABLE_SOURCES } from "../domain/platform";
import type { PlatformPushSettings } from "../infrastructure/privileged-platform-reads";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const CAP_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: n === 1 ? "1 por semana" : `${n} por semana` }));

/** D155 — "Controle do push": pause everything or one type, and the ceiling for every school's weekly cap. */
export function PushControls({ settings, action }: { settings: PlatformPushSettings; action: Action }) {
  const [state, submit, pending] = useActionState(action, null);
  useEffect(() => {
    if (state?.success) toast.success("Controle do push salvo.");
  }, [state]);

  return (
    <Card aria-labelledby="controle-push">
      <CardHeader id="controle-push" title="Controle do push" description="Pausar vale na hora: nada novo entra na fila de envio. Os avisos continuam chegando na caixa de avisos." />
      <form action={submit} onSubmit={keepFormSubmit(submit)} className="mt-4 flex flex-col gap-5">
        <FormError state={state} title="Não foi possível salvar" />
        <Checkbox name="pausedAll" value="on" defaultSelected={settings.pausedAll} description="Pausa todos os tipos abaixo de uma vez.">
          Pausar todo o push
        </Checkbox>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-label-md font-semibold">Pausar por tipo</legend>
          {PAUSABLE_SOURCES.map((source) => (
            <Checkbox key={source} name="pausedSources" value={source} defaultSelected={settings.pausedSources.includes(source)}>
              {PAUSABLE_SOURCE_LABEL[source]}
            </Checkbox>
          ))}
          <p className="text-label-sm text-muted-foreground">Sistema nunca é pausado.</p>
        </fieldset>
        <SelectField
          name="maxWeeklyCap" label="Teto semanal para qualquer escola" defaultValue={String(settings.maxWeeklyCap)} options={CAP_OPTIONS}
          description="Nenhuma escola passa deste número, mesmo que o limite dela seja maior." errors={fieldErrors(state, "maxWeeklyCap")} className="max-w-xs"
        />
        <div>
          <Button type="submit" loading={pending}>
            Salvar controle
          </Button>
        </div>
      </form>
    </Card>
  );
}
