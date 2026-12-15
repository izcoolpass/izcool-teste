"use client";

import { audienceChoices, toggleAudience, type AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import { Card, CardHeader } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { DateTimeField, TimeField } from "@/shared/ui/date-time-field";
import { MaskedField } from "@/shared/ui/masked-field";
import { OFFER_TYPE_ICON } from "@/shared/ui/offer-type-badge";
import { RadioCard, RadioGroup } from "@/shared/ui/radio";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { forcedLimit } from "../domain/benefit";
import {
  DISCOUNT_TYPE_LABEL, DISCOUNT_TYPES, EVENT_MAX_DAYS, FLASH_MAX_DAYS, LIMIT_RULE_LABEL, LIMIT_RULES, LIMIT_SCOPE_LABEL, LIMIT_SCOPES,
  OFFER_TYPE_HELP, OFFER_TYPE_LABEL, OFFER_TYPES, WEEKDAY_LONG, WEEKDAYS,
  type DiscountType, type LimitRule, type LimitScope, type OfferType,
} from "../domain/types";

type Errors = (field: string) => string[] | undefined;

/** The nine types as cards, each with its one-line explanation. A type is chosen once: editing shows it, locked (the monthly cap counts it at creation). */
export function TypeSection({ value, onChange, locked, errors }: { value: OfferType; onChange: (v: OfferType) => void; locked: boolean; errors: Errors }) {
  return (
    <Card aria-labelledby="tipo-oferta">
      <CardHeader id="tipo-oferta" title="Tipo de oferta" description={locked ? "O tipo não muda depois de criada. Para outro tipo, crie uma nova oferta." : "Promoções (qualquer tipo menos permanente) contam no limite mensal que a instituição definiu."} />
      <RadioGroup className="mt-4" label={<span className="sr-only">Tipo de oferta</span>} value={value} onChange={(v) => onChange(v as OfferType)} isDisabled={locked} errors={errors("offerType")} layout="grid">
        {OFFER_TYPES.map((t) => (
          <RadioCard key={t} value={t} title={OFFER_TYPE_LABEL[t]} description={OFFER_TYPE_HELP[t]} icon={OFFER_TYPE_ICON[t]} />
        ))}
      </RadioGroup>
      <input type="hidden" name="offerType" value={value} />
    </Card>
  );
}

export function DiscountSection({ offerType, type, onType, value, errors }: { offerType: OfferType; type: DiscountType; onType: (v: DiscountType) => void; value: string; errors: Errors }) {
  const needsValue = type === "percent" || type === "fixed";
  // A progressive offer raises a number, so a gift or a combo has nothing to raise.
  const allowed = offerType === "progressiva" ? DISCOUNT_TYPES.filter((d) => d === "percent" || d === "fixed") : DISCOUNT_TYPES;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField name="discountType" label="Tipo de desconto" value={type} onChange={(v) => onType(v as DiscountType)} options={allowed.map((d) => ({ value: d, label: DISCOUNT_TYPE_LABEL[d] }))} errors={errors("discountType")} />
      {type === "fixed" ? (
        <MaskedField key={type} mask="brl" name="discountValue" label="Valor do desconto (R$)" defaultValue={value} errors={errors("discountValue")} />
      ) : needsValue ? (
        <TextField key={type} name="discountValue" label="Percentual (1 a 100)" inputMode="decimal" defaultValue={value} errors={errors("discountValue")} />
      ) : (
        <p className="self-end pb-3 text-body-md text-muted-foreground">Brinde e combo não têm valor: descreva o que a pessoa recebe nos termos.</p>
      )}
    </div>
  );
}

export function LimitSection({ type, rule, onRule, onScope, defaults, errors }: { type: OfferType; rule: LimitRule; onRule: (v: LimitRule) => void; onScope?: (v: LimitScope) => void; defaults: { qty: string; scope: string; cooldown: string; max: string }; errors: Errors }) {
  const forced = forcedLimit(type);
  if (forced) {
    const text = type === "aniversario" ? "Uma vez por ano, por pessoa, no mês do aniversário." : "Uma única vez por pessoa, só para quem nunca usou nenhum benefício desta loja.";
    return <p className="rounded-card bg-subtle p-3 text-body-md">{text}</p>;
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField name="limitRule" label="Limite de uso" value={rule} onChange={(v) => onRule(v as LimitRule)} options={LIMIT_RULES.map((r) => ({ value: r, label: LIMIT_RULE_LABEL[r] }))} errors={errors("limitRule")} />
      <SelectField name="limitScope" label="Vale para" defaultValue={defaults.scope} onChange={(v) => onScope?.(v as LimitScope)} options={LIMIT_SCOPES.map((s) => ({ value: s, label: LIMIT_SCOPE_LABEL[s] }))} errors={errors("limitScope")} />
      {rule !== "unlimited" && rule !== "once_ever" && rule !== "cooldown" && rule !== "total_pool" ? (
        <TextField name="limitQty" label="Quantos usos" defaultValue={defaults.qty} inputMode="numeric" errors={errors("limitQty")} />
      ) : null}
      {rule === "cooldown" ? <TextField name="cooldownHours" label="Intervalo entre usos (horas)" defaultValue={defaults.cooldown} inputMode="numeric" errors={errors("cooldownHours")} /> : null}
      {rule === "total_pool" && type !== "estoque_limitado" ? <TextField name="maxRedemptions" label="Estoque total de usos" defaultValue={defaults.max} inputMode="numeric" errors={errors("maxRedemptions")} /> : null}
    </div>
  );
}

export function ScheduleSection({ days, onDays, type, defaults, errors, onText }: {
  days: readonly number[]; onDays: (d: number[]) => void; type: OfferType;
  /** The date and time fields are not native inputs: they tell the preview by name. */
  onText: (name: string, value: string) => void;
  defaults: { from: string; to: string; startsAt: string; endsAt: string }; errors: Errors;
}) {
  const windowed = type === "relampago" || type === "evento";
  const maxDays = type === "evento" ? EVENT_MAX_DAYS : FLASH_MAX_DAYS;
  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="weekdays" value={days.join(",")} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-label-md">Dias da semana</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {WEEKDAYS.map((d) => (
            <Checkbox key={d} isSelected={days.includes(d)} onChange={(on) => onDays(on ? [...days, d].sort() : days.filter((x) => x !== d))}>
              {WEEKDAY_LONG[d]}
            </Checkbox>
          ))}
        </div>
        {errors("weekdays")?.map((e) => <p key={e} role="alert" className="text-[13px] text-denied">{e}</p>)}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {type === "horario_morto" ? <p className="text-body-md text-muted-foreground sm:col-span-2">Escolha dias específicos da semana, um horário, ou os dois: é o que faz esta oferta valer só nos momentos de pouco movimento.</p> : null}
        <TimeField name="validFromTime" onValueChange={(v) => onText("validFromTime", v)} label="Horário: das" optional defaultValue={defaults.from} errors={errors("validFromTime")} />
        <TimeField name="validToTime" onValueChange={(v) => onText("validToTime", v)} label="Horário: até" optional defaultValue={defaults.to} errors={errors("validToTime")} />
        <DateTimeField name="startsAt" onValueChange={(v) => onText("startsAt", v)} label="Começa em" optional={!windowed} defaultValue={defaults.startsAt} errors={errors("startsAt")} />
        <DateTimeField name="endsAt" defaultTime="23:59" onValueChange={(v) => onText("endsAt", v)} label="Termina em" optional={!windowed} defaultValue={defaults.endsAt} errors={errors("endsAt")}
          description={windowed ? `No máximo ${maxDays} dias. Vale no horário da instituição.` : "Vale no horário da instituição."} />
      </div>
    </div>
  );
}

/** D167 — who the offer is for, as the boxes this institution has. The server re-validates the groups. */
export function AudienceField({ value, onChange, clientKind, dependents, errors }: { value: readonly AudienceGroup[]; onChange: (v: AudienceGroup[]) => void; clientKind: ClientKind; dependents: boolean; errors: Errors }) {
  const messages = errors("audience");
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={messages ? "audience-error" : undefined}>
      <legend className="mb-1 text-label-md">Quem pode usar</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {audienceChoices(clientKind, dependents).map((c) => (
          <Checkbox key={c.id} isSelected={c.groups.some((g) => value.includes(g))} onChange={(on) => onChange(toggleAudience(value, c, on))}>{c.label}</Checkbox>
        ))}
      </div>
      <input type="hidden" name="audience" value={value.join(",")} />
      {messages?.map((e) => <p key={e} id="audience-error" role="alert" className="text-[13px] text-denied">{e}</p>)}
    </fieldset>
  );
}
