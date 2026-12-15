"use client";

import { useActionState, useState, useTransition, type FormEvent } from "react";
import { Form } from "react-aria-components";
import { AUDIENCE_GROUPS, type AudienceGroup } from "@/shared/domain/audience";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import type { OfferPartnership, StoreBenefit } from "../application/read-models";
import { WINBACK_DEFAULT_DAYS, type DiscountType, type LimitRule, type LimitScope, type OfferType } from "../domain/types";
import { BenefitPreview } from "./benefit-preview";
import { AudienceField, DiscountSection, LimitSection, ScheduleSection, TypeSection } from "./benefit-fields";
import { TypeFields } from "./benefit-type-fields";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
/** The text fields the preview reads straight from the form as the store types. */
const PREVIEW_FIELDS = ["title", "discountValue", "description", "terms", "limitQty", "cooldownHours", "maxRedemptions", "validFromTime", "validToTime", "startsAt", "endsAt", "winbackDays", "progressiveEvery", "progressiveDiscountValue"] as const;

/** US7.1 — create (no `benefit`) or edit an offer. The server re-validates everything; the DB owns approval and the monthly cap. */
export function BenefitForm({ benefit, partnerships, action }: { benefit: StoreBenefit | null; partnerships: readonly OfferPartnership[]; action: Action }) {
  const [state, submit, pending] = useActionState(action, null);
  const [, startTransition] = useTransition();
  const [type, setType] = useState<OfferType>(benefit?.offerType ?? "permanente");
  const [discount, setDiscount] = useState<DiscountType>(benefit?.discountType ?? "percent");
  const [rule, setRule] = useState<LimitRule>(benefit?.limitRule ?? "per_day");
  const [days, setDays] = useState<number[]>(benefit?.validWeekdays ?? ALL_DAYS);
  const [scope, setScope] = useState<LimitScope>(benefit?.limitScope ?? "member");
  const [audience, setAudience] = useState<readonly AudienceGroup[]>(benefit?.audience ?? AUDIENCE_GROUPS);
  const [partnershipId, setPartnershipId] = useState("");
  // The institution decides the words and the boxes of "Quem pode usar".
  const institution = benefit ?? partnerships.find((p) => p.id === partnershipId) ?? null;
  const clientKind = institution?.clientKind ?? "school";
  const err = (field: string) => fieldErrors(state, field);
  // A progressive offer needs a number to raise: a gift or a combo gives way to a percentage.
  const chooseType = (next: OfferType) => {
    setType(next);
    if (next === "progressiva" && (discount === "gift" || discount === "combo")) setDiscount("percent");
  };
  const shown = (value: string | null | undefined, kind: DiscountType) => (value ? (kind === "percent" ? String(Number(value)) : value) : "");
  const discountValue = shown(benefit?.discountValue, benefit?.discountType ?? "percent");
  const typeDefaults = {
    max: String(benefit?.maxRedemptions ?? ""), winback: String(benefit?.winbackDays ?? WINBACK_DEFAULT_DAYS), every: String(benefit?.progressiveEvery ?? ""),
    bigger: shown(benefit?.progressiveDiscountValue, benefit?.discountType ?? "percent"), notify: benefit?.notifyMembers ?? false,
  };
  const [text, setText] = useState<Record<string, string>>({
    title: benefit?.title ?? "", discountValue, description: benefit?.description ?? "", terms: benefit?.terms ?? "",
    limitQty: String(benefit?.limitQty ?? 1), cooldownHours: String(benefit?.cooldownHours ?? ""), maxRedemptions: String(benefit?.maxRedemptions ?? ""),
    validFromTime: benefit?.validFromTime ?? "", validToTime: benefit?.validToTime ?? "", startsAt: benefit?.startsAtLocal ?? "", endsAt: benefit?.endsAtLocal ?? "",
    winbackDays: typeDefaults.winback, progressiveEvery: typeDefaults.every, progressiveDiscountValue: typeDefaults.bigger,
  });
  // Typing in any field bubbles here; the fields stay uncontrolled and the preview reads what they hold.
  const syncPreview = (event: FormEvent<HTMLElement>) => {
    const form = (event.target as HTMLElement).closest("form");
    if (!form) return;
    const data = new FormData(form);
    setText(Object.fromEntries(PREVIEW_FIELDS.map((f) => [f, String(data.get(f) ?? "")])));
  };

  return (
    <div onInput={syncPreview} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <Form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-6">
        {benefit ? <input type="hidden" name="benefitId" value={benefit.id} /> : null}
        <FormError state={state} title="Não foi possível salvar a oferta" />
        <TypeSection value={type} onChange={chooseType} locked={Boolean(benefit)} errors={err} />
        <Card aria-labelledby="oferta">
          <CardHeader id="oferta" title="A oferta" description="O que aparece no catálogo." />
          <div className="mt-5 flex flex-col gap-4">
            {benefit ? (
              <p className="text-body-md">
                <span className="text-muted-foreground">Instituição: </span>
                <span className="font-semibold">{benefit.schoolName}</span>
                <input type="hidden" name="partnershipId" value="" />
              </p>
            ) : (
              <SelectField name="partnershipId" value={partnershipId} onChange={setPartnershipId} label="Instituição" placeholder="Escolha a instituição" options={partnerships.map((p) => ({ value: p.id, label: p.schoolName }))} errors={err("partnershipId")} />
            )}
            <TextField name="title" label="Título" placeholder="20% em todo o cardápio" defaultValue={benefit?.title ?? ""} errors={err("title")} />
            <DiscountSection offerType={type} type={discount} onType={setDiscount} value={discountValue} errors={err} />
            {institution ? (
              <AudienceField value={audience} onChange={setAudience} clientKind={clientKind} dependents={institution.dependents} errors={err} />
            ) : (
              <p className="text-body-md text-muted-foreground">Escolha a instituição para dizer quem pode usar a oferta.</p>
            )}
            <TextareaField name="description" label="Descrição" optional rows={3} maxLength={600} defaultValue={benefit?.description ?? ""} errors={err("description")} />
            <TextareaField name="terms" label="Condições" optional rows={3} maxLength={1000} defaultValue={benefit?.terms ?? ""} errors={err("terms")} description="Exclusões, como “não vale para delivery”." />
          </div>
        </Card>
        <Card aria-labelledby="regras">
          <CardHeader id="regras" title="Regras de uso" description="Quantas vezes, quando e até quando a oferta vale." />
          <div className="mt-5 flex flex-col gap-5">
            <TypeFields type={type} discount={discount} defaults={typeDefaults} errors={err} />
            <LimitSection
              type={type} rule={rule} onRule={setRule} onScope={setScope} errors={err}
              defaults={{ qty: String(benefit?.limitQty ?? 1), scope: benefit?.limitScope ?? "member", cooldown: String(benefit?.cooldownHours ?? ""), max: String(benefit?.maxRedemptions ?? "") }}
            />
            <ScheduleSection
              days={days} onDays={setDays} type={type} errors={err} onText={(name, value) => setText((t) => ({ ...t, [name]: value }))}
              defaults={{ from: benefit?.validFromTime ?? "", to: benefit?.validToTime ?? "", startsAt: benefit?.startsAtLocal ?? "", endsAt: benefit?.endsAtLocal ?? "" }}
            />
          </div>
        </Card>
        <div className="flex justify-end">
          <Button type="submit" size="lg" loading={pending}>
            {benefit ? "Salvar oferta" : "Criar oferta"}
          </Button>
        </div>
      </Form>
      <BenefitPreview input={{ type, discount, rule, scope, audience, clientKind, days, text }} />
    </div>
  );
}
