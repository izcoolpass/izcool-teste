"use client";

import { useActionState, useEffect } from "react";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { toast } from "@/shared/ui/toast-store";
import type { SchoolPushControl } from "../infrastructure/privileged-platform-reads";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D155 — super admin: the school's weekly push cap (up to the platform max) and whether the school may edit it. */
export function SchoolPushCapForm({ schoolId, control, action }: { schoolId: string; control: SchoolPushControl; action: Action }) {
  const [state, submit, pending] = useActionState(action, null);
  useEffect(() => {
    if (state?.success) toast.success("Push por semana salvo.");
  }, [state]);
  const options = Array.from({ length: control.maxWeeklyCap + 1 }, (_, n) => ({ value: String(n), label: n === 1 ? "1 por semana" : `${n} por semana` }));
  // Same as the school's form: a cap above the platform maximum stays as it is unless the admin picks another.
  if (control.weeklyCap > control.maxWeeklyCap) options.push({ value: String(control.weeklyCap), label: `${control.weeklyCap} por semana (acima do teto, vale ${control.maxWeeklyCap})` });

  return (
    <Card aria-labelledby="push-semana">
      <CardHeader id="push-semana" title="Push por semana" description={`Quantos pushes de ofertas cada pessoa recebe por semana. O teto da plataforma é ${control.maxWeeklyCap}.`} />
      <form action={submit} onSubmit={keepFormSubmit(submit)} className="mt-4 flex flex-col gap-4">
        <FormError state={state} title="Não foi possível salvar" />
        <input type="hidden" name="schoolId" value={schoolId} />
        <SelectField name="cap" label="Pushes por semana, por pessoa" defaultValue={String(control.weeklyCap)} options={options} errors={fieldErrors(state, "cap")} className="max-w-xs" />
        <Checkbox name="locked" value="on" defaultSelected={control.locked}>
          Travar para a escola não editar
        </Checkbox>
        <div>
          <Button type="submit" loading={pending}>
            Salvar
          </Button>
        </div>
      </form>
    </Card>
  );
}
