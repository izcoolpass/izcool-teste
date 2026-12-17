"use client";

import { Building2, UserCog } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { CLIENT_KIND_LABEL, CLIENT_KINDS } from "@/shared/domain/client-terms";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import type { FormOptions } from "../application/read-models";
import { slugify, suggestPrefix, UF } from "../domain/school";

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

/** US1.1 (Stitch 3): the school and its first coordinator in one submit. */
export function SchoolForm({ action, options }: { action: Action; options: FormOptions }) {
  const [state, submit, pending] = useActionState(action, null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [prefix, setPrefix] = useState<string | null>(null);
  const err = (field: string) => fieldErrors(state, field);

  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-6">
      <FormError state={state} title="Não foi possível cadastrar a instituição" />
      <Card>
        <SectionTitle icon={<Building2 />} title="Dados da instituição" description="Identificação do tenant e do prefixo da carteirinha." />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            name="kind"
            label="Tipo de cliente"
            description="Empresa troca as palavras das telas: colaboradores no lugar de alunos e funcionários, RH no lugar de coordenação."
            className="sm:col-span-2"
            defaultValue="school"
            options={CLIENT_KINDS.map((k) => ({ value: k, label: CLIENT_KIND_LABEL[k] }))}
            errors={err("kind")}
          />
          <TextField name="name" label="Nome" className="sm:col-span-2" value={name} onChange={setName} errors={err("name")} />
          <TextField
            name="slug"
            label="Identificador"
            description="Usado em endereços. Letras minúsculas, números e hífens."
            value={slug ?? slugify(name)}
            onChange={setSlug}
            errors={err("slug")}
          />
          <TextField
            name="memberCodePrefix"
            label="Prefixo do código da carteirinha"
            description={`De 2 a 6 letras ou números. Ex.: ${(prefix ?? suggestPrefix(name)) || "CP"}-7K4QX`}
            value={prefix ?? suggestPrefix(name)}
            onChange={(v) => setPrefix(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
            inputClassName="uppercase tracking-wider"
            errors={err("memberCodePrefix")}
          />
          <SelectField
            name="planId"
            label="Plano"
            defaultValue={options.plans[0]?.id}
            options={options.plans.map((p) => ({ value: p.id, label: `${p.name} · até ${p.maxMembers.toLocaleString("pt-BR")} membros` }))}
            errors={err("planId")}
          />
          <SelectField
            name="networkId"
            label="Rede"
            optional
            placeholder="Independente"
            options={[{ value: "", label: "Independente" }, ...options.networks.map((n) => ({ value: n.id, label: n.name }))]}
            errors={err("networkId")}
          />
          <TextField name="city" label="Cidade" optional errors={err("city")} />
          <SelectField name="state" label="UF" optional placeholder="—" options={[{ value: "", label: "—" }, ...UF.map((u) => ({ value: u, label: u }))]} errors={err("state")} />
          <MaskedField mask="phone" name="whatsapp" label="WhatsApp da secretaria" optional description="Aparece para os alunos pedirem ajuda." errors={err("whatsapp")} />
        </div>
      </Card>

      <Card>
        <SectionTitle icon={<UserCog />} title="Primeiro responsável" description="Coordenador da escola ou gestor de RH da empresa: quem administra o painel." />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="coordinatorName" label="Nome completo" autoComplete="off" errors={err("coordinatorName")} />
          <TextField name="coordinatorEmail" type="email" label="E-mail" autoComplete="off" spellCheck="false" errors={err("coordinatorEmail")} />
        </div>
      </Card>

      <Alert tone="info" title="O convite vai direto para o e-mail do responsável">
        Ninguém vê nem copia o link. Se a pessoa já tem conta, ela só recebe o acesso depois de aceitar o convite. A instituição começa em teste; você ativa quando o contrato estiver assinado.
      </Alert>
      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          Cadastrar instituição e convidar o responsável
        </Button>
      </div>
    </Form>
  );
}
