"use client";

import { Building2, ShieldCheck } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Form } from "react-aria-components";
import { formatBrPhone } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { CLIENT_KIND_LABEL, CLIENT_KINDS } from "@/shared/domain/client-terms";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import type { SchoolEditView } from "../application/edit-ports";
import { EDIT_REASON_MAX, EDIT_REASON_MIN, IDENTITY_LOCKED_MESSAGE, NOTHING_CHANGED_MESSAGE } from "../domain/school-edit";
import { UF } from "../domain/school";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function SectionTitle({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-soft-foreground [&_svg]:size-5">
        {icon}
      </span>
      <CardHeader title={title} description={description} />
    </div>
  );
}

/** What to do about a refusal, where the generic explanation of the error code would mislead. */
function refusalHelp(state: FormState): ReactNode {
  if (!state || state.success) return undefined;
  if (state.error.message === NOTHING_CHANGED_MESSAGE) return "Todos os campos estão iguais ao que já estava salvo. Altere pelo menos um dado antes de salvar, ou use “Cancelar” para voltar sem mudar nada.";
  if (state.error.code === "CONFLICT") return "Outra instituição já usa o valor dos campos marcados em vermelho. Escolha outro identificador ou prefixo e salve de novo.";
  return undefined;
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

/**
 * D133 — the super admin edits a school as support. The identifier and the card prefix are fields only
 * while the school has no members; afterwards they are shown read-only and not posted. The reason is
 * mandatory and, with the author's name, stays in the "Alterações" card.
 */
export function SchoolEditForm({ school, action, doneHref }: { school: SchoolEditView; action: Action; doneHref: Route }) {
  const router = useRouter();
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Alterações salvas. Elas ficam no histórico da instituição.");
      router.push(doneHref);
    }
    return result;
  }, null);
  // keepFormSubmit: a refused save keeps everything typed (a plain form action resets the fields).
  const [, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const err = (field: string) => fieldErrors(state, field);
  const locked = school.totalMembers > 0;
  const reasonReady = reason.trim().length >= EDIT_REASON_MIN;

  return (
    <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-6">
      <input type="hidden" name="schoolId" value={school.id} />
      <FormError state={state} title="Não foi possível salvar" details={refusalHelp(state)} />
      <Card>
        <SectionTitle icon={<Building2 />} title="Dados da instituição" description="Nome, localização, plano e contato da secretaria." />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            name="kind"
            label="Tipo de cliente"
            description="Empresa troca as palavras das telas: colaboradores no lugar de alunos e funcionários, RH no lugar de coordenação."
            className="sm:col-span-2"
            defaultValue={school.kind}
            options={CLIENT_KINDS.map((k) => ({ value: k, label: CLIENT_KIND_LABEL[k] }))}
            errors={err("kind")}
          />
          <TextField name="name" label="Nome" className="sm:col-span-2" defaultValue={school.name} errors={err("name")} />
          <TextField name="city" label="Cidade" optional defaultValue={school.city ?? ""} errors={err("city")} />
          <SelectField name="state" label="UF" optional placeholder="—" defaultValue={school.state ?? ""} options={[{ value: "", label: "—" }, ...UF.map((u) => ({ value: u, label: u }))]} errors={err("state")} />
          <SelectField
            name="planId" label="Plano" defaultValue={school.planId} errors={err("planId")}
            options={school.plans.map((p) => ({ value: p.id, label: `${p.name} · até ${p.maxMembers.toLocaleString("pt-BR")} membros` }))}
          />
          <TextField
            name="memberLimit" label="Limite de membros" inputMode="numeric" defaultValue={String(school.memberLimit)} errors={err("memberLimit")}
            description={`Hoje são ${school.activeMembers.toLocaleString("pt-BR")} membros ativos: o limite não pode ficar abaixo disso.`}
          />
          <SelectField
            name="networkId" label="Rede" optional placeholder="Independente" defaultValue={school.networkId ?? ""} errors={err("networkId")}
            options={[{ value: "", label: "Independente" }, ...school.networks.map((n) => ({ value: n.id, label: n.name }))]}
          />
          <MaskedField mask="phone" name="whatsapp" label="WhatsApp da secretaria" optional defaultValue={school.whatsapp ? formatBrPhone(school.whatsapp) : ""} errors={err("whatsapp")} />
        </div>
      </Card>

      <Card>
        <SectionTitle icon={<ShieldCheck />} title="Identificador e prefixo" description="Endereço interno da instituição e prefixo do código das carteirinhas." />
        {locked ? (
          <div className="grid gap-4">
            <Alert tone="info" title="Travados: a instituição já tem membros">
              {IDENTITY_LOCKED_MESSAGE}
            </Alert>
            <dl className="grid gap-3 text-body-md sm:grid-cols-2">
              <ReadOnly label="Identificador" value={school.slug} />
              <ReadOnly label="Prefixo da carteirinha" value={school.memberCodePrefix} />
            </dl>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="slug" label="Identificador" description="Letras minúsculas, números e hífens." defaultValue={school.slug} errors={err("slug")} />
            <TextField
              name="memberCodePrefix" label="Prefixo do código da carteirinha" description="De 2 a 6 letras ou números. Muda só enquanto não há membros."
              defaultValue={school.memberCodePrefix} inputClassName="uppercase tracking-wider" errors={err("memberCodePrefix")}
            />
          </div>
        )}
      </Card>

      <Card>
        <TextareaField name="reason" label="Motivo da alteração" rows={3} maxLength={EDIT_REASON_MAX} onChange={setReason} description={`Obrigatório, no mínimo ${EDIT_REASON_MIN} caracteres. Fica no histórico, com o seu nome. O botão “Salvar alterações” libera quando o motivo estiver preenchido.`} errors={err("reason")} />
      </Card>
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink href={doneHref} variant="secondary" size="lg">
          Cancelar
        </ButtonLink>
        <Button type="submit" size="lg" loading={pending} isDisabled={!reasonReady}>
          Salvar alterações
        </Button>
      </div>
    </Form>
  );
}
