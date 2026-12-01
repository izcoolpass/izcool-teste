"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { audienceHint, audienceLabel, BODY_MAX, NOTICE_AUDIENCES, NOTICE_WEEKLY_CAP, TITLE_MAX, type NoticeAudience } from "../domain/notification";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
type Terms = Pick<ClientTerms, "Students" | "Employees" | "students">;

/** D145 — write a notice; the number of accounts it reaches is shown before the coordination confirms. Disabled once the week's cap is spent. */
export function SchoolNoticeForm({ terms, usedThisWeek, pushUsed = false, preview, send }: { terms: Terms; usedThisWeek: number; /** D155: this week's push notice is already spent. */ pushUsed?: boolean; preview: Action; send: Action }) {
  const [audience, setAudience] = useState<NoticeAudience>("all");
  const [draft, setDraft] = useState<FormData | null>(null);
  const [recipients, setRecipients] = useState(0);
  const [state, setState] = useState<FormState>(null);
  const [formKey, setFormKey] = useState(0);
  const [checking, startCheck] = useTransition();
  const [sending, startSend] = useTransition();
  const capped = usedThisWeek >= NOTICE_WEEKLY_CAP;

  // onSubmit, not `action`: a function form action makes React reset the fields, losing the draft on cancel or failure.
  const review = (form: FormData) =>
    startCheck(async () => {
      const result = await preview(null, form);
      setState(result);
      if (result?.success) {
        setRecipients((result.data as { recipients: number }).recipients);
        setDraft(form);
      }
    });

  const confirm = () => {
    if (!draft) return;
    startSend(async () => {
      const result = await send(null, draft);
      setState(result);
      if (result?.success) {
        setDraft(null);
        setAudience("all");
        setFormKey((k) => k + 1);
        const askedPush = draft.get("push") !== null;
        const pushed = (result.data as { pushQueued?: number }).pushQueued ?? 0;
        // Paused by the platform (D155) or everyone over the weekly cap: the notice reached the inbox only.
        toast.success(askedPush && pushed === 0 ? "Aviso enviado só para a caixa de avisos: o push está pausado ou todos já atingiram o limite da semana." : "Aviso enviado.");
      } else setDraft(null);
    });
  };

  return (
    <Card aria-labelledby="notice-form-title">
      <CardHeader id="notice-form-title" title="Novo aviso" description={`Chega na caixa de avisos do app e, se você marcar, também no celular. Sem e-mail. ${NOTICE_WEEKLY_CAP} por semana (${usedThisWeek} nos últimos 7 dias).`} />
      {capped ? <Alert tone="warning" title="Limite da semana atingido">Quando o aviso mais antigo passar de 7 dias, você pode enviar outro.</Alert> : null}
      <form key={formKey} onSubmit={(e) => { e.preventDefault(); review(new FormData(e.currentTarget)); }} className="flex flex-col gap-4">
        <FormError state={draft ? null : state} title="Não foi possível enviar" />
        <TextField name="title" label="Título" maxLength={TITLE_MAX} isDisabled={capped} errors={fieldErrors(state, "title")} />
        <TextareaField name="body" label="Texto" rows={4} maxLength={BODY_MAX} isDisabled={capped} errors={fieldErrors(state, "body")} />
        <SelectField
          name="audience" label="Quem recebe" value={audience} onChange={(v) => setAudience(v as NoticeAudience)} isDisabled={capped}
          options={NOTICE_AUDIENCES.map((a) => ({ value: a, label: audienceLabel(a, terms), description: audienceHint(a, terms) }))}
          errors={fieldErrors(state, "audience")}
        />
        <Checkbox name="push" value="on" isDisabled={capped || pushUsed} description={pushUsed ? "O push da semana já foi usado. Quando o último passar de 7 dias, você pode usar outro." : "Chega como notificação no aparelho de quem ativou os avisos. Só um aviso por semana pode ir assim."}>
          Enviar também no celular (1 por semana)
        </Checkbox>
        <div className="flex justify-end">
          <Button type="submit" loading={checking} isDisabled={capped}>Revisar e enviar</Button>
        </div>
      </form>
      <ConfirmDialog
        isOpen={draft !== null} onOpenChange={(open) => { if (!open) setDraft(null); }} title="Enviar este aviso?" confirmLabel="Enviar aviso" destructive={false} pending={sending} onConfirm={confirm}
        description={`${String(draft?.get("title") ?? "")} · ${audienceLabel(audience, terms)}`}
      >
        <Alert tone="info" title={recipients === 1 ? "1 conta vai receber" : `${recipients.toLocaleString("pt-BR")} contas vão receber`}>
          O aviso não pode ser apagado depois. A lista abaixo guarda o título, o público e quantas contas receberam.
        </Alert>
      </ConfirmDialog>
    </Card>
  );
}
