"use client";

import { useActionState, useTransition, type ReactNode } from "react";
import { Form } from "react-aria-components";
import { formatBrPhone } from "@/shared/domain/phone";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { CategoryOption, PartnerProfileView } from "../application/read-models";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US6.3 — the store describes itself; the school's members see this in the catalog. */
export function PartnerProfileForm({ profile, categories, action, logo }: { profile: PartnerProfileView; categories: readonly CategoryOption[]; action: Action; logo: ReactNode }) {
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) toast.success("Perfil da loja salvo.");
    return result;
  }, null);
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);

  return (
    <div className="flex flex-col gap-6">
      <Card aria-labelledby="logo-loja">
        <CardHeader id="logo-loja" title="Logo" description="Aparece no catálogo, ao lado dos benefícios." />
        <div className="mt-5">{logo}</div>
      </Card>
      <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-6">
        <FormError state={state} title="Não foi possível salvar o perfil" />
        <Card aria-labelledby="dados-loja">
          <CardHeader id="dados-loja" title="Dados da loja" description="O que aparece no catálogo ao lado de cada benefício." />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField name="tradeName" label="Nome da loja" defaultValue={profile.tradeName} errors={err("tradeName")} />
            <SelectField name="categoryId" label="Categoria" defaultValue={profile.categoryId} options={categories.map((c) => ({ value: c.id, label: c.name }))} errors={err("categoryId")} />
            <TextField name="legalName" label="Razão social" optional defaultValue={profile.legalName ?? ""} errors={err("legalName")} />
            {profile.cnpj ? (
              <>
                <input type="hidden" name="cnpj" value={profile.cnpj} />
                <MaskedField mask="cnpj" name="cnpjView" label="CNPJ" defaultValue={profile.cnpj} isReadOnly description="O CNPJ não pode ser alterado depois de informado." />
              </>
            ) : (
              <MaskedField mask="cnpj" name="cnpj" label="CNPJ" optional errors={err("cnpj")} description="Informe uma vez; depois não muda." />
            )}
            <TextareaField className="sm:col-span-2" name="description" label="Descrição" optional rows={3} maxLength={600} defaultValue={profile.description ?? ""} errors={err("description")} />
          </div>
        </Card>
        <Card aria-labelledby="contato-loja">
          <CardHeader id="contato-loja" title="Contato e valor médio" description="O telefone e o WhatsApp aparecem no catálogo." />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <MaskedField mask="phone" name="phone" label="Telefone" optional defaultValue={profile.phone ? formatBrPhone(profile.phone) : ""} errors={err("phone")} />
            <MaskedField mask="phone" name="whatsapp" label="WhatsApp" optional defaultValue={profile.whatsapp ? formatBrPhone(profile.whatsapp) : ""} errors={err("whatsapp")} />
            <TextField name="instagram" label="Instagram" optional placeholder="sualoja" defaultValue={profile.instagram ?? ""} errors={err("instagram")} />
            <TextField name="website" label="Site" optional placeholder="sualoja.com.br" defaultValue={profile.website?.replace(/^https:\/\//, "") ?? ""} errors={err("website")} />
            <MaskedField
              mask="brl" name="avgTicket" label="Ticket médio (R$)" optional defaultValue={profile.avgTicket ?? ""} errors={err("avgTicket")}
              description="Quanto um cliente gasta em média. Base da economia estimada quando o atendente não digita o valor da compra."
            />
          </div>
        </Card>
        <div className="flex justify-end">
          <Button type="submit" size="lg" loading={pending}>
            Salvar perfil
          </Button>
        </div>
      </Form>
    </div>
  );
}
