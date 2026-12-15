"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { formatBrPhone } from "@/shared/domain/phone";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { PartnerAdminDetail } from "../application/edit-ports";
import type { CategoryOption } from "../application/read-models";
import { EDIT_REASON_MAX, EDIT_REASON_MIN } from "../domain/partner-edit";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D133 — the super admin edits a store as support. Same fields and rules as the owner's profile
 * (the logo and the cover stay with the owner), plus a mandatory reason that stays in the history.
 */
export function PartnerEditForm({ partner, categories, action, doneHref }: { partner: PartnerAdminDetail; categories: readonly CategoryOption[]; action: Action; doneHref: Route }) {
  const router = useRouter();
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      toast.success("Alterações salvas. Elas ficam no histórico da loja.");
      router.push(doneHref);
    }
    return result;
  }, null);
  const err = (field: string) => fieldErrors(state, field);

  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-6">
      <input type="hidden" name="partnerId" value={partner.id} />
      <FormError state={state} title="Não foi possível salvar" />
      <Card aria-labelledby="dados-loja">
        <CardHeader id="dados-loja" title="Dados da loja" description="O que aparece no catálogo ao lado de cada benefício." />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="tradeName" label="Nome da loja" defaultValue={partner.tradeName} errors={err("tradeName")} />
          <SelectField name="categoryId" label="Categoria" defaultValue={partner.categoryId} options={categories.map((c) => ({ value: c.id, label: c.name }))} errors={err("categoryId")} />
          <TextField name="legalName" label="Razão social" optional defaultValue={partner.legalName ?? ""} errors={err("legalName")} />
          <MaskedField
            mask="cnpj" name="cnpj" label="CNPJ" optional={partner.cnpj === null} defaultValue={partner.cnpj ?? ""} errors={err("cnpj")}
            description="Pode ser corrigido, mas não apagado. Cada CNPJ vale para uma loja só."
          />
          <TextareaField className="sm:col-span-2" name="description" label="Descrição" optional rows={3} maxLength={600} defaultValue={partner.description ?? ""} errors={err("description")} />
        </div>
      </Card>
      <Card aria-labelledby="contato-loja">
        <CardHeader id="contato-loja" title="Contato e valor médio" description="O telefone e o WhatsApp aparecem no catálogo." />
        <div className="grid gap-4 sm:grid-cols-2">
          <MaskedField mask="phone" name="phone" label="Telefone" optional defaultValue={partner.phone ? formatBrPhone(partner.phone) : ""} errors={err("phone")} />
          <MaskedField mask="phone" name="whatsapp" label="WhatsApp" optional defaultValue={partner.whatsapp ? formatBrPhone(partner.whatsapp) : ""} errors={err("whatsapp")} />
          <TextField name="instagram" label="Instagram" optional placeholder="sualoja" defaultValue={partner.instagram ?? ""} errors={err("instagram")} />
          <TextField name="website" label="Site" optional placeholder="sualoja.com.br" defaultValue={partner.website?.replace(/^https:\/\//, "") ?? ""} errors={err("website")} />
          <MaskedField mask="brl" name="avgTicket" label="Ticket médio (R$)" optional defaultValue={partner.avgTicket ?? ""} errors={err("avgTicket")} description="Base da economia estimada quando o atendente não digita o valor da compra." />
        </div>
      </Card>
      <Card>
        <TextareaField name="reason" label="Motivo da alteração" rows={3} maxLength={EDIT_REASON_MAX} description={`Obrigatório, no mínimo ${EDIT_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`} errors={err("reason")} />
      </Card>
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink href={doneHref} variant="secondary" size="lg">
          Cancelar
        </ButtonLink>
        <Button type="submit" size="lg" loading={pending}>
          Salvar alterações
        </Button>
      </div>
    </Form>
  );
}
