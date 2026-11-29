"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D148 — "Excluir conta": what goes, a code to the account's e-mail, then the code. The confirm action
 * redirects to the login page once the account is gone, so a success never renders here.
 */
export function DeleteAccount({ email, blocked, requestCode, confirm }: { email: string; blocked: string | null; requestCode: Action; confirm: Action }) {
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [requestState, request, requesting] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await requestCode(previous, data);
    if (result?.success) {
      setSentAt(Date.now());
      toast.success("Código enviado.");
    }
    return result;
  }, null);
  const [confirmState, submit, deleting] = useActionState(confirm, null);

  if (blocked) return <p className="text-body-md text-muted-foreground">{blocked}</p>;
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="danger" title="A exclusão é definitiva">
        Todos os seus dados são excluídos e não dá para recuperar: suas carteirinhas, as fotos, os dependentes ligados a você e o seu login. O histórico de descontos fica nas lojas sem o seu nome nem o código da carteirinha.
      </Alert>
      <Form action={request} className="flex flex-col gap-2">
        <FormError state={requestState} title="Não foi possível enviar o código" />
        <Button type="submit" variant={sentAt ? "secondary" : "danger-outline"} loading={requesting} className="self-start">
          {sentAt ? "Enviar outro código" : "Enviar código para o meu e-mail"}
        </Button>
        <p className="text-label-sm text-muted-foreground">O código vai para {email} e vale por 15 minutos.</p>
      </Form>
      {sentAt ? (
        <Form key={sentAt} action={submit} className="flex flex-col gap-4">
          <FormError state={confirmState} title="A conta não foi excluída" />
          <TextField name="code" label="Código de 6 números" inputMode="numeric" autoComplete="one-time-code" maxLength={6} isRequired errors={fieldErrors(confirmState, "code")} />
          <Button type="submit" variant="danger" loading={deleting} className="self-start">
            <Trash2 aria-hidden /> Excluir minha conta para sempre
          </Button>
        </Form>
      ) : null}
    </div>
  );
}
