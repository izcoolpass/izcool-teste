"use client";

import { useActionState, useMemo } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { BULLET_LENGTH, BULLET_MAX, DESCRIPTION_MAX } from "../domain/pricing";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

export interface PlanFormDefaults {
  id: string;
  name: string;
  /** pt-BR text such as "1.290,00". */
  monthlyPrice: string;
  maxMembers: string;
  description: string;
  /** One bullet per line. */
  bullets: string;
  isPublic: boolean;
  sortOrder: string;
}

/** Create (the id is typed once) and edit (the id is fixed) of a plan. */
export function PlanForm({ action, defaults, mode, successMessage }: { action: Action; defaults: PlanFormDefaults; mode: "create" | "edit"; successMessage?: string }) {
  const wrapped = useMemo(() => (successMessage ? withSuccessToast(action, successMessage) : action), [action, successMessage]);
  const [state, submit, pending] = useActionState(wrapped, null);
  const err = (field: string) => fieldErrors(state, field);

  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-6">
      <FormError state={state} title="Não foi possível salvar o plano" />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          {mode === "create" ? (
            <TextField name="id" label="Identificador" description="Letras minúsculas, números e sublinhado. Não muda depois." defaultValue={defaults.id} errors={err("id")} autoComplete="off" spellCheck="false" isRequired />
          ) : null}
          <TextField name="name" label="Nome do plano" defaultValue={defaults.name} errors={err("name")} isRequired />
          <TextField name="monthlyPrice" label="Valor mensal (R$)" description="Preço de tabela. Exemplo: 1.290,00" inputMode="decimal" defaultValue={defaults.monthlyPrice} errors={err("monthlyPrice")} isRequired />
          <TextField name="maxMembers" label="Limite de membros ativos" inputMode="numeric" defaultValue={defaults.maxMembers} errors={err("maxMembers")} isRequired />
          <TextField name="sortOrder" label="Ordem na lista" description="Menor número aparece primeiro." inputMode="numeric" defaultValue={defaults.sortOrder} errors={err("sortOrder")} isRequired />
          <TextField name="description" label="Descrição curta para o site" optional className="sm:col-span-2" description={`Até ${DESCRIPTION_MAX} caracteres.`} defaultValue={defaults.description} errors={err("description")} />
          <TextareaField
            name="bullets"
            label="Destaques do plano"
            optional
            rows={6}
            className="sm:col-span-2"
            description={`Um por linha, até ${BULLET_MAX} linhas de ${BULLET_LENGTH} caracteres.`}
            defaultValue={defaults.bullets}
            errors={err("bullets")}
          />
          <Checkbox name="isPublic" defaultSelected={defaults.isPublic} className="sm:col-span-2" description="O plano só aparece na página do site quando a opção geral de mostrar preços também estiver ligada.">
            Mostrar no site
          </Checkbox>
        </div>
      </Card>
      {mode === "edit" ? (
        <Alert tone="info" title="Escolas já cadastradas não mudam">
          Alterar o valor ou o limite do plano vale para as próximas escolas. Cada escola mantém o limite de membros que já tem.
        </Alert>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          {mode === "create" ? "Criar plano" : "Salvar plano"}
        </Button>
      </div>
    </Form>
  );
}
