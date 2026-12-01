"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { Radio, RadioGroup } from "@/shared/ui/radio";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import { BODY_MAX, TITLE_MAX } from "../domain/notification";
import type { PlatformScope } from "../domain/platform";
import { AudiencePicker, type AudienceOptions } from "./audience-picker";

export type { AudienceOptions };
type Action = (state: FormState, data: FormData) => Promise<FormState>;
type Reach = { accounts: number; devices: number };

const n = (value: number, one: string, many: string) => (value === 1 ? `1 ${one}` : `${value.toLocaleString("pt-BR")} ${many}`);

/** D155 — the super admin's notice: write it, see how many accounts and devices it reaches, confirm. */
export function PlatformNoticeForm({ options, preview, send }: { options: AudienceOptions; preview: Action; send: Action }) {
  const [scope, setScope] = useState<PlatformScope>(options.account ? "account" : "all");
  const [kind, setKind] = useState("notice");
  const [draft, setDraft] = useState<FormData | null>(null);
  const [reach, setReach] = useState<Reach>({ accounts: 0, devices: 0 });
  const [state, setState] = useState<FormState>(null);
  const [formKey, setFormKey] = useState(0);
  const [checking, startCheck] = useTransition();
  const [sending, startSend] = useTransition();

  // onSubmit, not `action`: a function form action resets the fields, losing the draft on cancel or failure.
  const review = (form: FormData) =>
    startCheck(async () => {
      const result = await preview(null, form);
      setState(result);
      if (result?.success) {
        setReach(result.data as Reach);
        setDraft(form);
      }
    });

  const confirm = () => {
    if (!draft) return;
    startSend(async () => {
      const result = await send(null, draft);
      setState(result);
      setDraft(null);
      if (result?.success) {
        setFormKey((k) => k + 1);
        toast.success("Aviso enviado.");
      }
    });
  };

  return (
    <Card aria-labelledby="novo-aviso">
      <CardHeader id="novo-aviso" title="Novo aviso" description="Chega na caixa de avisos de quem recebe, e no celular de quem ativou o push." />
      <form key={formKey} onSubmit={(e) => { e.preventDefault(); review(new FormData(e.currentTarget)); }} className="mt-4 flex flex-col gap-4">
        <FormError state={draft ? null : state} title="Não foi possível enviar" />
        <RadioGroup name="kind" label="Tipo" value={kind} onChange={setKind} errors={fieldErrors(state, "kind")}>
          <Radio value="notice"><strong className="font-semibold">Comunicado.</strong> Respeita o limite semanal, a preferência de cada pessoa e as pausas.</Radio>
          <Radio value="system"><strong className="font-semibold">Sistema.</strong> Aviso essencial: ignora limite, preferência e pausas e não gasta o limite da semana.</Radio>
        </RadioGroup>
        <TextField name="title" label="Título" maxLength={TITLE_MAX} errors={fieldErrors(state, "title")} />
        <TextareaField name="body" label="Texto" rows={4} maxLength={BODY_MAX} errors={fieldErrors(state, "body")} />
        <TextField name="link" label="Link interno" optional description="Um caminho dentro do app, como /carteirinha/beneficios." errors={fieldErrors(state, "link")} />
        <AudiencePicker key={options.account?.id ?? "none"} scope={scope} onScope={setScope} options={options} errors={(name) => fieldErrors(state, name)} />
        <div className="flex justify-end">
          <Button type="submit" loading={checking}>Ver alcance</Button>
        </div>
      </form>
      <ConfirmDialog
        isOpen={draft !== null} onOpenChange={(open) => { if (!open) setDraft(null); }} title="Enviar este aviso?" confirmLabel="Enviar aviso" destructive={false} pending={sending} onConfirm={confirm}
        description={String(draft?.get("title") ?? "")}
      >
        <Alert tone={reach.accounts === 0 ? "warning" : "info"} title={`${n(reach.accounts, "conta vai", "contas vão")} receber`}>
          {n(reach.devices, "aparelho com push ativo pode receber", "aparelhos com push ativo podem receber")} no celular. O aviso não pode ser apagado depois.
        </Alert>
      </ConfirmDialog>
    </Card>
  );
}
