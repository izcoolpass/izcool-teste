"use client";

import { Printer } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { Form } from "react-aria-components";
import type { ClientTerms } from "@/shared/domain/client-terms";
import type { Result } from "@/shared/kernel/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { formatInteger } from "@/shared/ui/format";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import type { CodeBatch } from "../application/activation-codes";
import { MAX_CODE_BATCH } from "../domain/activation-codes";
import type { RegistrableKind } from "../domain/member";
import { ActivationSlips } from "./activation-slips";

export type CodeBatchState = Result<CodeBatch> | null;

/** US3.5 (Stitch 13): choose who gets a code, generate, print. The plaintext lives only in this state. */
export function ActivationCodeForm({ action, withoutAccount, classGroups, schoolName, brandName, activateUrl, terms: t }: {
  action: (state: CodeBatchState, data: FormData) => Promise<CodeBatchState>;
  withoutAccount: Record<RegistrableKind, number>;
  classGroups: readonly string[];
  schoolName: string;
  brandName: string;
  activateUrl: string;
  terms: ClientTerms;
}) {
  const [round, setRound] = useState(0);
  const [state, submit, pending] = useActionState(async (previous: CodeBatchState, data: FormData) => {
    const result = await action(previous, data);
    // A new round clears the form, so "Trocar também códigos ainda válidos" never stays ticked.
    if (result?.success) setRound((n) => n + 1);
    return result;
  }, null);
  const [kind, setKind] = useState<RegistrableKind>("student");
  const err = (field: string) => fieldErrors(state, field);
  const batch = state?.success ? state.data : null;
  const unprinted = (batch?.codes.length ?? 0) > 0;

  // Leaving the page loses the codes for good: let the browser ask first (its own generic text).
  useEffect(() => {
    if (!unprinted) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unprinted]);

  return (
    <div className="flex flex-col gap-6">
      <Card className="print:hidden">
        <Form key={round} action={submit} onSubmit={keepFormSubmit(submit)} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormError state={state} title="Não foi possível gerar os códigos" />
          </div>
          <SelectField
            name="kind"
            label="Para quem"
            value={kind}
            onChange={(v) => setKind(v === "employee" ? "employee" : "student")}
            options={[
              { value: "student", label: `${t.Students} sem acesso (${formatInteger(withoutAccount.student)})` },
              { value: "employee", label: `${t.Employees} sem acesso (${formatInteger(withoutAccount.employee)})` },
            ]}
            errors={err("kind")}
          />
          {kind === "student" ? (
            <SelectField
              name="classGroup"
              label="Turma"
              defaultValue=""
              options={[{ value: "", label: "Todas as turmas" }, ...classGroups.map((g) => ({ value: g, label: g }))]}
              errors={err("classGroup")}
            />
          ) : (
            <input type="hidden" name="classGroup" value="" />
          )}
          <TextField
            key={kind}
            name="quantity"
            label="Quantos códigos"
            type="number"
            inputMode="numeric"
            defaultValue={String(Math.min(MAX_CODE_BATCH, Math.max(1, withoutAccount[kind])))}
            description={`Até ${MAX_CODE_BATCH} por vez, em ordem alfabética.`}
            errors={err("quantity")}
          />
          <Checkbox name="replace" value="on" className="self-end" description="Os papéis já entregues param de funcionar.">
            Trocar também códigos ainda válidos
          </Checkbox>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" loading={pending}>
              Gerar códigos
            </Button>
          </div>
        </Form>
      </Card>

      {batch && batch.codes.length === 0 ? (
        <Alert tone="info" title="Ninguém precisa de código agora">
          Todos os cartões escolhidos já têm acesso ou um código válido. Marque “Trocar também códigos ainda válidos” para gerar outros.
        </Alert>
      ) : null}
      {batch && batch.codes.length > 0 ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
            <Alert tone="warning" title={`${formatInteger(batch.codes.length)} códigos gerados. Imprima agora`}>
              Por segurança, os códigos não aparecem de novo. Se a folha se perder, gere um novo lote marcando “Trocar também códigos ainda válidos”.
            </Alert>
            <Button onPress={() => window.print()}>
              <Printer aria-hidden />
              Imprimir
            </Button>
          </div>
          <ActivationSlips codes={batch.codes} schoolName={schoolName} brandName={brandName} activateUrl={activateUrl} validDays={batch.validDays} />
        </>
      ) : null}
    </div>
  );
}
