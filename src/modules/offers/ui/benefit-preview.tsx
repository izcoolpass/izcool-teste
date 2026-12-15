import type { AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import { Card, CardHeader } from "@/shared/ui/card";
import type { OfferTerms } from "../application/read-models";
import { forcedLimit } from "../domain/benefit";
import type { DiscountType, LimitRule, LimitScope, OfferType } from "../domain/types";
import { OFFER_TYPE_HELP } from "../domain/types";
import { OfferFacts, OfferTypeBadge } from "./offer-facts";

/** What the form holds right now: the text fields as typed, plus the choices kept in state. */
export interface PreviewInput {
  type: OfferType;
  discount: DiscountType;
  rule: LimitRule;
  scope: LimitScope;
  audience: readonly AudienceGroup[];
  clientKind: ClientKind;
  days: readonly number[];
  text: Readonly<Record<string, string>>;
}

const whole = (value: string | undefined): number | null => {
  const n = Number((value ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** "12,50" or "1.250,00" or "20" → "12.50" / "20"; null when it is not a usable amount yet. */
function amount(value: string | undefined, type: DiscountType): string | null {
  if (type !== "percent" && type !== "fixed") return null;
  const raw = (value ?? "").replace(/[^\d.,]/g, "");
  const normal = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  return type === "percent" && Number(normal) > 100 ? null : normal;
}

/** A date typed in the form, shown as typed: the preview reads it as UTC and prints it in UTC. */
const instant = (local: string | undefined): string | null => (local ? `${local}:00.000Z` : null);

export function previewTerms(input: PreviewInput): OfferTerms {
  const forced = forcedLimit(input.type);
  const { text } = input;
  return {
    offerType: input.type,
    discountType: input.discount,
    discountValue: amount(text.discountValue, input.discount),
    audience: [...input.audience],
    clientKind: input.clientKind,
    limitRule: forced?.limitRule ?? input.rule,
    limitQty: forced?.limitQty ?? whole(text.limitQty) ?? 1,
    limitScope: forced?.limitScope ?? input.scope,
    cooldownHours: whole(text.cooldownHours),
    maxRedemptions: whole(text.maxRedemptions),
    winbackDays: input.type === "reconquista" ? whole(text.winbackDays) : null,
    progressiveEvery: input.type === "progressiva" ? whole(text.progressiveEvery) : null,
    progressiveDiscountValue: input.type === "progressiva" ? amount(text.progressiveDiscountValue, input.discount) : null,
    validWeekdays: [...input.days],
    validFromTime: text.validFromTime || null,
    validToTime: text.validToTime || null,
    startsAt: instant(text.startsAt),
    endsAt: instant(text.endsAt),
  };
}

/** The offer as the student reads it in the catalog, updated while the store types. */
export function BenefitPreview({ input }: { input: PreviewInput }) {
  const { text } = input;
  return (
    <Card aria-labelledby="previa" className="lg:sticky lg:top-6">
      <CardHeader id="previa" title="Como fica no catálogo" description="A prévia muda enquanto você preenche." />
      <h3 className="mt-4 text-title-md">{text.title?.trim() || "Título da oferta"}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <OfferTypeBadge type={input.type} />
      </div>
      <p className="mt-2 text-body-md text-muted-foreground">{OFFER_TYPE_HELP[input.type]}</p>
      <div className="mt-4">
        <OfferFacts offer={previewTerms(input)} timeZone="UTC" />
      </div>
      {text.description?.trim() ? <p className="mt-4 text-body-md">{text.description.trim()}</p> : null}
      {text.terms?.trim() ? <p className="mt-3 text-body-md text-muted-foreground">Condições: {text.terms.trim()}</p> : null}
    </Card>
  );
}
