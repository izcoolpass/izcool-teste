"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Form, Tabs, type Key } from "react-aria-components";
import { Card } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { toast } from "@/shared/ui/toast-store";
import type { SchoolEditView } from "../application/edit-ports";
import { NOTHING_CHANGED_MESSAGE } from "../domain/school-edit";
import { DataFields, IdentityFields, PlanFields } from "./school-edit-fields";
import { changedFields, initialEditValues, parseEditTab, tabsWithErrors, type EditField, type EditTab } from "./school-edit-model";
import { SchoolEditSaveBar } from "./school-edit-save-bar";
import { EditPanel, EditTabList } from "./school-edit-tabs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** What to do about a refusal, where the generic explanation of the error code would mislead. */
function refusalHelp(state: FormState): ReactNode {
  if (!state || state.success) return undefined;
  if (state.error.message === NOTHING_CHANGED_MESSAGE) return "Todos os campos estão iguais ao que já estava salvo. Altere pelo menos um dado antes de salvar, ou use “Cancelar” para voltar sem mudar nada.";
  if (state.error.code === "CONFLICT") return "Outra instituição já usa o valor dos campos marcados em vermelho, na aba Identificação. Escolha outro identificador ou prefixo e salve de novo.";
  return undefined;
}

/** Keeps the open tab in `?aba=` so a refresh or coming back lands on it, without a server round trip. */
function writeTabToUrl(tab: EditTab) {
  const url = new URL(window.location.href);
  url.searchParams.set("aba", tab);
  window.history.replaceState(null, "", url);
}

/**
 * D133 — the super admin edits a school as support. The data tabs are ONE form with ONE save bar: hidden
 * tabs stay mounted so their fields are posted, the bar lists what changed, and a refused field opens its
 * tab. The "Dependentes" tab holds switches that save on their own, each with its reason.
 */
export function SchoolEditForm({ school, action, doneHref, initialTab, dependents }: {
  school: SchoolEditView; action: Action; doneHref: Route; initialTab: string | undefined; dependents: ReactNode;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<EditTab>(() => parseEditTab(initialTab));
  const selectTab = (next: EditTab) => {
    setTab(next);
    writeTabToUrl(next);
  };
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Alterações salvas. Elas ficam no histórico da instituição.");
      router.push(doneHref);
    } else if (result) {
      const bad = tabsWithErrors(result.error.fields);
      if (bad[0]) selectTab(bad[0]);
    }
    return result;
  }, null);
  // keepFormSubmit: a refused save keeps everything typed (a plain form action resets the fields).
  const [, startTransition] = useTransition();
  const [initial] = useState(() => initialEditValues(school));
  const [values, setValues] = useState(initial);
  const [reason, setReason] = useState("");
  const onValue = (field: EditField, value: string) => setValues((v) => ({ ...v, [field]: value }));
  const err = (field: string) => fieldErrors(state, field);
  const changed = changedFields(initial, values);
  const errorTabs = state && !state.success ? tabsWithErrors(state.error.fields) : [];
  const fields = { school, err, onValue };

  return (
    <Tabs selectedKey={tab} onSelectionChange={(k: Key) => selectTab(parseEditTab(String(k)))} className="flex flex-col gap-4">
      <EditTabList errors={errorTabs} />
      <EditPanel id="dependentes" intro="Opções da família. Cada opção salva na hora, com o próprio motivo, e não usa o botão “Salvar alterações” das outras abas.">
        {dependents}
      </EditPanel>
      <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-4">
        <input type="hidden" name="schoolId" value={school.id} />
        <FormError state={state} title="Não foi possível salvar" details={refusalHelp(state)} />
        <EditPanel id="dados" intro="Nome, tipo, local, rede e contato. O tipo vale para toda a instituição: Empresa troca as palavras das telas de todos os membros e do RH.">
          <Card><DataFields {...fields} /></Card>
        </EditPanel>
        <EditPanel id="plano" intro="Plano contratado e quantos membros a instituição pode ter. Com o limite cheio, a coordenação ou o RH não cadastra mais ninguém.">
          <Card><PlanFields {...fields} /></Card>
        </EditPanel>
        <EditPanel id="identificacao" intro="Endereço interno da instituição e prefixo do código das carteirinhas. Só mudam enquanto não há membros, porque os códigos já emitidos levam o prefixo.">
          <Card><IdentityFields {...fields} /></Card>
        </EditPanel>
        <SchoolEditSaveBar
          changed={changed} reason={reason} onReason={setReason} reasonErrors={err("reason")} pending={pending} doneHref={doneHref}
          className={tab === "dependentes" && changed.length === 0 ? "hidden" : undefined}
        />
      </Form>
    </Tabs>
  );
}
