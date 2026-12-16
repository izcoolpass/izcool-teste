"use client";

import { Save, Send } from "lucide-react";
import { cloneElement, useRef, useState, useTransition, type FormEvent, type ReactElement } from "react";
import type { LegalBodyEditorProps } from "@/modules/privacy";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { fieldErrors, FormError, type FormState } from "@/shared/ui/form-status";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import { publishDocumentAction, saveDraftAction } from "../actions";
import { DiscardDraftButton } from "./discard-draft-button";
import { PublishDialog } from "./publish-dialog";

export interface DocumentEditorProps {
  docType: string;
  defaultTitle: string;
  defaultEffectiveOn: string;
  defaultRequiresReacceptance: boolean;
  /** Today in São Paulo (`YYYY-MM-DD`): the date field's minimum. */
  today: string;
  /** Latest day the date field accepts. */
  maxDate: string;
  fromDraft: boolean;
  /** No version was ever published: the confirmation says everyone it applies to must accept. */
  firstVersion: boolean;
  /** The server-rendered `LegalBodyEditor` (textarea named `body` + live preview); the form injects the `errors` prop so a failed save marks the field itself. */
  bodyEditor: ReactElement<LegalBodyEditorProps>;
}

/** Title, text, effective date and re-acceptance; saves a draft or publishes behind a confirmation. */
export function DocumentEditor({ docType, defaultTitle, defaultEffectiveOn, defaultRequiresReacceptance, today, maxDate, fromDraft, firstVersion, bodyEditor }: DocumentEditorProps) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(null);
  const [saving, startSave] = useTransition();
  const [publishing, startPublish] = useTransition();
  const [snapshot, setSnapshot] = useState({ title: defaultTitle, effectiveOn: defaultEffectiveOn, requires: defaultRequiresReacceptance });

  const send = (action: (previous: FormState, data: FormData) => Promise<FormState>, message: string, after?: () => void) => async () => {
    const result = await action(null, new FormData(form.current ?? undefined));
    setState(result);
    after?.();
    if (result?.success) toast.success(message);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    startSave(send(saveDraftAction, "Rascunho salvo."));
  };
  const ask = () => {
    const data = new FormData(form.current ?? undefined);
    setSnapshot({ title: String(data.get("title") ?? ""), effectiveOn: String(data.get("effectiveOn") ?? ""), requires: data.get("requiresReacceptance") !== null });
    setOpen(true);
  };

  return (
    <form ref={form} onSubmit={save} className="flex flex-col gap-5">
      <input type="hidden" name="docType" value={docType} />
      {fromDraft ? <Alert tone="info" title="Rascunho em edição">Este texto ainda não foi publicado. Ele só vale depois de você publicar.</Alert> : null}
      <FormError state={state} title="Não foi possível salvar" />
      <TextField name="title" label="Título" defaultValue={defaultTitle} errors={fieldErrors(state, "title")} isRequired />
      {cloneElement(bodyEditor, { errors: fieldErrors(state, "body") })}
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="effectiveOn" type="date" label="Vigente a partir de" defaultValue={defaultEffectiveOn} errors={fieldErrors(state, "effectiveOn")} description={`Hoje ou até ${maxDate.split("-").reverse().join("/")}. Uma data futura agenda a versão.`} />
        <Checkbox name="requiresReacceptance" defaultSelected={defaultRequiresReacceptance} description="Mudança importante: marque. Correção pequena: deixe desmarcado.">
          Pedir novo aceite de quem aceitou a versão anterior
        </Checkbox>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="outline" loading={saving}>
          <Save aria-hidden />
          Salvar rascunho
        </Button>
        <Button variant="primary" onPress={ask}>
          <Send aria-hidden />
          Publicar…
        </Button>
        {fromDraft ? <DiscardDraftButton docType={docType} disabled={saving || publishing} /> : null}
      </div>
      <PublishDialog isOpen={open} onOpenChange={setOpen} title={snapshot.title} effectiveOn={snapshot.effectiveOn} today={today} requiresReacceptance={snapshot.requires} firstVersion={firstVersion} pending={publishing} onConfirm={() => startPublish(send(publishDocumentAction, "Versão publicada.", () => setOpen(false)))} />
    </form>
  );
}
