"use client";

import { MessageCircle } from "lucide-react";
import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { parseBirthDate } from "@/shared/domain/date";
import { whatsappLink } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { buttonVariants } from "@/shared/ui/button-variants";
import { cn } from "@/shared/ui/cn";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import { DEPENDENT_RELATIONSHIPS, isAdultOn, RELATIONSHIP_LABEL } from "../domain/dependent";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const OPTIONS = DEPENDENT_RELATIONSHIPS.map((value) => ({ value, label: RELATIONSHIP_LABEL[value] }));

/** Only a hint: the server decides who is an adult on the school's calendar day. */
function looksAdult(birthDate: string): boolean {
  const today = new Date().toLocaleDateString("sv");
  const iso = parseBirthDate(birthDate, today);
  return iso !== null && isAdultOn(iso, today);
}

/** A CPF or e-mail already in use: the message says what clashed; this says what to do (not the generic CONFLICT text). */
function conflictDetails(state: FormState, org: string, staff: string) {
  if (!state || state.success || state.error.code !== "CONFLICT") return undefined;
  const field = state.error.fields?.cpf ? "o CPF" : state.error.fields?.email ? "o e-mail" : null;
  if (!field) return undefined;
  return `Confira ${field} digitado no formulário. Se estiver certo, essa pessoa já está cadastrada nesta ${org}: fale com a ${staff} antes de pedir de novo. Nada foi enviado.`;
}

/** D144 — the holder asks for a dependent. The lock warning comes before the button; the school's WhatsApp comes after sending (D38). */
export function DependentRequestForm({ action, org, staff, whatsapp, canAsk }: { action: Action; org: string; staff: string; whatsapp: string | null; canAsk: boolean }) {
  const [sent, setSent] = useState<{ name: string; adult: boolean; round: number } | null>(null);
  const [adult, setAdult] = useState(false);
  const [relationship, setRelationship] = useState("");
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Pedido enviado.");
      setSent({ name: String(data.get("fullName") ?? ""), adult: Boolean((result.data as { adult?: boolean } | undefined)?.adult), round: (sent?.round ?? 0) + 1 });
      setAdult(false);
      setRelationship("");
    }
    return result;
  }, null);
  const text = sent ? `Olá, pedi a inclusão de ${sent.name} como dependente no izcool pass e preciso da aprovação.` : "";

  return (
    <div className="flex flex-col gap-4">
      {sent ? (
        <Alert tone="success" title="Pedido enviado">
          A {staff} recebeu um e-mail e decide o pedido. {sent.adult ? "Quando for aprovado, a pessoa recebe um convite por e-mail para criar o acesso." : "Quando for aprovado, a carteirinha aparece na troca de perfil."}
          {whatsapp ? (
            <a href={whatsappLink(whatsapp, text)} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "secondary" }), "mt-3")}>
              <MessageCircle aria-hidden /> Avisar a {staff} pelo WhatsApp
            </a>
          ) : null}
        </Alert>
      ) : null}
      {canAsk ? (
        <Form key={sent?.round ?? 0} action={submit} className="flex flex-col gap-4">
          <FormError state={state} title="Não foi possível enviar o pedido" details={conflictDetails(state, org, staff)} />
          <TextField name="fullName" label="Nome completo" autoComplete="off" isRequired errors={fieldErrors(state, "fullName")} />
          <MaskedField mask="cpf" name="cpf" label="CPF" autoComplete="off" isRequired errors={fieldErrors(state, "cpf")} />
          <MaskedField mask="date" name="birthDate" label="Data de nascimento" placeholder="dd/mm/aaaa" autoComplete="off" isRequired onValueChange={(v) => setAdult(looksAdult(v))} errors={fieldErrors(state, "birthDate")} />
          <SelectField name="relationship" label="Parentesco" options={OPTIONS} isRequired onChange={setRelationship} errors={fieldErrors(state, "relationship")} />
          {relationship === "outro" ? <TextField name="relationshipNote" label="Descreva o parentesco" maxLength={80} isRequired errors={fieldErrors(state, "relationshipNote")} /> : null}
          {adult ? (
            <TextField name="email" type="email" label="E-mail da pessoa" description="Quem tem 18 anos ou mais entra com login próprio: o convite vai para este e-mail." autoComplete="off" isRequired errors={fieldErrors(state, "email")} />
          ) : null}
          <Alert tone="warning" title="A vaga fica travada por 6 meses">
            Depois que a {org} aprovar, a vaga fica presa por 6 meses, mesmo se você remover a pessoa. Confira os dados antes de enviar.
          </Alert>
          <Button type="submit" loading={pending} className="self-start">
            Enviar pedido
          </Button>
        </Form>
      ) : (
        <p className="text-body-md text-muted-foreground">Nenhuma vaga grátis livre agora. Quando uma vaga for liberada ou terminar a trava de 6 meses, o formulário volta a aparecer.</p>
      )}
    </div>
  );
}
