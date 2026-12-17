"use client";

import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Switch } from "@/shared/ui/switch";
import { toast } from "@/shared/ui/toast-store";
import { ALWAYS_SENT_NOTE, NETWORK_NOTICE_PREFS, type NetworkNoticePrefs } from "../domain/network-notice-prefs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D181 - the administrator picks which notices of the network reach this inbox; saved with the button, not on each click. */
export function NetworkNoticePrefsCard({ prefs, action }: { prefs: NetworkNoticePrefs; action: Action }) {
  const [on, setOn] = useState(prefs);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Preferências salvas.");
    return result;
  }, null);
  return (
    <Card aria-labelledby="o-que-receber">
      <CardHeader id="o-que-receber" title="O que você quer receber" description="Vale para a rede do perfil que você está usando. Os avisos chegam só aqui, nesta lista." />
      <Form action={submit} onSubmit={keepFormSubmit(submit)} className="mt-4 flex flex-col gap-3">
        {NETWORK_NOTICE_PREFS.map(({ key, label }) => (
          <div key={key}>
            <input type="hidden" name={key} value={String(on[key])} />
            <Switch isSelected={on[key]} onChange={(value) => setOn((current) => ({ ...current, [key]: value }))}>{label}</Switch>
          </div>
        ))}
        <p className="text-body-md text-muted-foreground">{ALWAYS_SENT_NOTE}</p>
        <FormError state={state} title="Não foi possível salvar" />
        <Button type="submit" loading={pending} className="self-start">Salvar</Button>
      </Form>
    </Card>
  );
}
