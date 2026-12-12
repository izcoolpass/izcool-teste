"use client";

import { formatBrPhone } from "@/shared/domain/phone";
import { CLIENT_KIND_LABEL, CLIENT_KINDS } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import type { SchoolEditView } from "../application/edit-ports";
import { IDENTITY_LOCKED_MESSAGE } from "../domain/school-edit";
import { UF } from "../domain/school";
import type { EditField } from "./school-edit-model";

/** What every tab's fields need: the starting values, the server's errors and a way to report each change. */
export interface FieldsProps {
  school: SchoolEditView;
  err: (field: string) => string[] | undefined;
  onValue: (field: EditField, value: string) => void;
}

export function DataFields({ school, err, onValue }: FieldsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        name="kind" label="Tipo de cliente" className="sm:col-span-2" defaultValue={school.kind} errors={err("kind")} onChange={(v) => onValue("kind", v)}
        description="Empresa troca as palavras das telas: colaboradores no lugar de alunos e funcionários, RH no lugar de coordenação."
        options={CLIENT_KINDS.map((k) => ({ value: k, label: CLIENT_KIND_LABEL[k] }))}
      />
      <TextField name="name" label="Nome" className="sm:col-span-2" defaultValue={school.name} errors={err("name")} onChange={(v) => onValue("name", v)} />
      <TextField name="city" label="Cidade" optional defaultValue={school.city ?? ""} errors={err("city")} onChange={(v) => onValue("city", v)} />
      <SelectField
        name="state" label="UF" optional placeholder="—" defaultValue={school.state ?? ""} errors={err("state")} onChange={(v) => onValue("state", v)}
        options={[{ value: "", label: "—" }, ...UF.map((u) => ({ value: u, label: u }))]}
      />
      <SelectField
        name="networkId" label="Rede" optional placeholder="Independente" defaultValue={school.networkId ?? ""} errors={err("networkId")} onChange={(v) => onValue("networkId", v)}
        options={[{ value: "", label: "Independente" }, ...school.networks.map((n) => ({ value: n.id, label: n.name }))]}
      />
      <MaskedField
        mask="phone" name="whatsapp" label="WhatsApp da secretaria" optional errors={err("whatsapp")} onValueChange={(v) => onValue("whatsapp", v)}
        defaultValue={school.whatsapp ? formatBrPhone(school.whatsapp) : ""}
      />
    </div>
  );
}

export function PlanFields({ school, err, onValue }: FieldsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        name="planId" label="Plano" defaultValue={school.planId} errors={err("planId")} onChange={(v) => onValue("planId", v)}
        options={school.plans.map((p) => ({ value: p.id, label: `${p.name} · até ${p.maxMembers.toLocaleString("pt-BR")} membros` }))}
      />
      <TextField
        name="memberLimit" label="Limite de membros" inputMode="numeric" defaultValue={String(school.memberLimit)} errors={err("memberLimit")} onChange={(v) => onValue("memberLimit", v)}
        description={`Hoje são ${school.activeMembers.toLocaleString("pt-BR")} membros ativos: o limite não pode ficar abaixo disso.`}
      />
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

/** D133 — identifier and prefix are fields only while the school has no members; afterwards read-only and not posted. */
export function IdentityFields({ school, err, onValue }: FieldsProps) {
  if (school.totalMembers > 0) {
    return (
      <div className="grid gap-4">
        <Alert tone="info" title="Travados: a instituição já tem membros">
          {IDENTITY_LOCKED_MESSAGE}
        </Alert>
        <dl className="grid gap-3 text-body-md sm:grid-cols-2">
          <ReadOnly label="Identificador" value={school.slug} />
          <ReadOnly label="Prefixo da carteirinha" value={school.memberCodePrefix} />
        </dl>
      </div>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="slug" label="Identificador" description="Letras minúsculas, números e hífens." defaultValue={school.slug} errors={err("slug")} onChange={(v) => onValue("slug", v)} />
      <TextField
        name="memberCodePrefix" label="Prefixo do código da carteirinha" description="De 2 a 6 letras ou números. Muda só enquanto não há membros."
        defaultValue={school.memberCodePrefix} inputClassName="uppercase tracking-wider" errors={err("memberCodePrefix")} onChange={(v) => onValue("memberCodePrefix", v)}
      />
    </div>
  );
}
