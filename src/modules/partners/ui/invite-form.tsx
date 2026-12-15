"use client";

import { Send } from "lucide-react";
import { useActionState, useTransition } from "react";
import { Form } from "react-aria-components";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import type { CategoryOption } from "../application/read-models";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US6.1 — three fields; the store completes its own profile after the invite. */
export function InviteStoreForm({ categories, action }: { categories: readonly CategoryOption[]; action: Action }) {
  const [state, submit, pending] = useActionState(withSuccessToast(action, "Convite enviado."), null);
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);
  return (
    <Card aria-labelledby="convidar-loja">
      <CardHeader id="convidar-loja" title="Convidar uma loja" description="A loja recebe um e-mail para criar o acesso e completar o próprio perfil." />
      <Form onSubmit={keepFormSubmit(submit, startTransition)} className="mt-5 flex flex-col gap-4" key={state?.success ? "sent" : "form"}>
        <FormError state={state} title="Não foi possível convidar a loja" />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField name="tradeName" label="Nome da loja" errors={err("tradeName")} />
          <TextField name="ownerEmail" type="email" label="E-mail do responsável" autoComplete="off" spellCheck="false" errors={err("ownerEmail")} />
          <SelectField name="categoryId" label="Categoria" placeholder="Escolha" options={categories.map((c) => ({ value: c.id, label: c.name }))} errors={err("categoryId")} />
        </div>
        {state?.success ? (
          <Alert tone="success" title="Convite enviado">
            Se o e-mail puder receber o convite, ele chega em instantes. A loja aparece na lista abaixo quando a parceria existir.
          </Alert>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            <Send aria-hidden />
            Enviar convite
          </Button>
        </div>
      </Form>
    </Card>
  );
}
