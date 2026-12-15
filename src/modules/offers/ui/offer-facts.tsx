import { CalendarClock, Clock, Repeat2, Sparkles, Tag, Users } from "lucide-react";
import type { ReactNode } from "react";
import { audienceLabel } from "@/shared/domain/audience";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { OfferTypeTag } from "@/shared/ui/offer-type-badge";
import type { OfferTerms } from "../application/read-models";
import { dateTimeLabel, discountLabel, limitLabel, offerRuleLabel, scheduleLabel } from "../domain/describe";
import { OFFER_TYPE_LABEL, type BenefitStatus, type ReviewStatus } from "../domain/types";

const APPROVAL: Record<ReviewStatus, { text: string; tone: BadgeTone }> = {
  pending: { text: "Aguardando aprovação", tone: "warning" },
  approved: { text: "Aprovada", tone: "success" },
  rejected: { text: "Recusada", tone: "danger" },
};

const STATUS: Record<BenefitStatus, { text: string; tone: BadgeTone }> = {
  draft: { text: "Rascunho", tone: "neutral" },
  active: { text: "Ativa", tone: "success" },
  paused: { text: "Pausada", tone: "warning" },
  archived: { text: "Arquivada", tone: "neutral" },
};

export function OfferTypeBadge({ type }: { type: OfferTerms["offerType"] }) {
  return <OfferTypeTag type={type} label={OFFER_TYPE_LABEL[type]} />;
}

export function ApprovalBadge({ approval }: { approval: ReviewStatus }) {
  return <Badge tone={APPROVAL[approval].tone}>{APPROVAL[approval].text}</Badge>;
}

export function BenefitStatusBadge({ status }: { status: BenefitStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].text}</Badge>;
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-body-md [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle-foreground">
      {icon}
      <span>{children}</span>
    </li>
  );
}

function windowLabel(offer: OfferTerms, timeZone: string): string | null {
  return offer.startsAt && offer.endsAt ? `${dateTimeLabel(offer.startsAt, timeZone)} até ${dateTimeLabel(offer.endsAt, timeZone)}`
    : offer.endsAt ? `Até ${dateTimeLabel(offer.endsAt, timeZone)}`
    : offer.startsAt ? `A partir de ${dateTimeLabel(offer.startsAt, timeZone)}`
    : null;
}

/** The type's own rule ("Só os primeiros 50"); an event already shows its dates as the window. */
function TypeRule({ offer, timeZone }: { offer: OfferTerms; timeZone: string }) {
  const rule = offer.offerType === "evento" ? null : offerRuleLabel(offer, timeZone);
  return rule ? <Fact icon={<Sparkles aria-hidden />}>{rule}</Fact> : null;
}

/** The rules without the discount, for cards that show the discount as their own highlight. */
export function OfferRules({ offer, timeZone }: { offer: OfferTerms; timeZone: string }) {
  const window = windowLabel(offer, timeZone);
  return (
    <ul className="flex flex-col gap-1.5">
      <Fact icon={<Repeat2 aria-hidden />}>{limitLabel(offer.limitRule, offer.limitQty, offer.limitScope, offer.cooldownHours, offer.maxRedemptions)}</Fact>
      <TypeRule offer={offer} timeZone={timeZone} />
      <Fact icon={<Clock aria-hidden />}>{scheduleLabel(offer.validWeekdays, offer.validFromTime, offer.validToTime)}</Fact>
      {window ? <Fact icon={<CalendarClock aria-hidden />}>{window}</Fact> : null}
      <Fact icon={<Users aria-hidden />}>{audienceLabel(offer.audience, offer.clientKind)}</Fact>
    </ul>
  );
}

/** One offer's terms in words, the same on the store, school and member screens. */
export function OfferFacts({ offer, timeZone }: { offer: OfferTerms; timeZone: string }) {
  const window = windowLabel(offer, timeZone);
  return (
    <ul className="flex flex-col gap-1.5">
      <Fact icon={<Tag aria-hidden />}>
        <span className="font-semibold">{discountLabel(offer.discountType, offer.discountValue)}</span>
      </Fact>
      <Fact icon={<Repeat2 aria-hidden />}>{limitLabel(offer.limitRule, offer.limitQty, offer.limitScope, offer.cooldownHours, offer.maxRedemptions)}</Fact>
      <TypeRule offer={offer} timeZone={timeZone} />
      <Fact icon={<Clock aria-hidden />}>{scheduleLabel(offer.validWeekdays, offer.validFromTime, offer.validToTime)}</Fact>
      {window ? <Fact icon={<CalendarClock aria-hidden />}>{window}</Fact> : null}
      <Fact icon={<Users aria-hidden />}>{audienceLabel(offer.audience, offer.clientKind)}</Fact>
    </ul>
  );
}
