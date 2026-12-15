"use client";

import { useActionState, useMemo } from "react";
import { Form } from "react-aria-components";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

export interface PricesFormDefaults {
  showPublicPrices: boolean;
  /** pt-BR text such as "49,90", or "" when not set. */
  dependentPackPrice: string;
  freeDependents: string;
  packSize: string;
}

/** Platform-level values: the site switch and the dependent package (D07). Stored and shown only, no behavior changes. */
export function PricesForm({ action, defaults }: { action: Action; defaults: PricesFormDefaults }) {
  const wrapped = useMemo(() => withSuccessToast(action, "Valores salvos."), [action]);
  const [state, submit, pending] = useActionState(wrapped, null);
  const err = (field: string) => fieldErrors(state, field);
  return (
    <Card aria-labelledby="valores-plataforma">
      <CardHeader id="valores-plataforma" title="Valores da plataforma" description="Valem para todas as escolas. Hoje só ficam guardados e aparecem aqui e no site; nenhuma regra de dependentes muda." />
      <Form action={submit} onSubmit={keepFormSubmit(submit)} className="mt-5 flex flex-col gap-5">
        <FormError state={state} title="Não foi possível salvar os valores" />
        <Checkbox name="showPublicPrices" defaultSelected={defaults.showPublicPrices} description="Desligado, a página do site não mostra planos nem preços.">
          Mostrar preços na página do site
        </Checkbox>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField name="freeDependents" label="Dependentes sem custo" description="Por titular, de 0 a 4." inputMode="numeric" defaultValue={defaults.freeDependents} errors={err("freeDependents")} isRequired />
          <TextField name="packSize" label="Dependentes por pacote" description="O total não passa de 4." inputMode="numeric" defaultValue={defaults.packSize} errors={err("packSize")} isRequired />
          <TextField name="dependentPackPrice" label="Pacote de dependentes (mensal, R$)" optional description="Exemplo: 49,90" inputMode="decimal" defaultValue={defaults.dependentPackPrice} errors={err("dependentPackPrice")} />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            Salvar valores
          </Button>
        </div>
      </Form>
    </Card>
  );
}
