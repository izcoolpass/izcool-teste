import { Ticket } from "lucide-react";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import type { SchoolBenefit } from "../application/read-models";
import { ApprovalBadge, BenefitStatusBadge, OfferFacts, OfferTypeBadge } from "./offer-facts";
import { ReviewButtons } from "./review-buttons";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function Offer({ offer, action, canReview }: { offer: SchoolBenefit; action: Action; canReview: boolean }) {
  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-control bg-white ring-1 ring-border">
            {offer.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- private logo checked per request; the optimizer would cache it for everyone
              <img src={offer.logoUrl} alt="" className="size-full object-contain p-1" />
            ) : (
              <Ticket aria-hidden className="size-5 text-subtle-foreground" />
            )}
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{offer.title}</p>
            <p className="text-body-md text-muted-foreground">{offer.tradeName}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OfferTypeBadge type={offer.offerType} />
          <ApprovalBadge approval={offer.approval} />
          {offer.status !== "active" ? <BenefitStatusBadge status={offer.status} /> : null}
        </div>
      </div>
      <OfferFacts offer={offer} timeZone={offer.timeZone} />
      {offer.description ? <p className="text-body-md">{offer.description}</p> : null}
      {offer.terms ? <p className="text-body-md text-muted-foreground">Condições: {offer.terms}</p> : null}
      {offer.approval === "rejected" && offer.reviewNote ? <p className="text-body-md text-denied">Motivo da recusa: {offer.reviewNote}</p> : null}
      {canReview ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ReviewButtons benefitId={offer.id} approval={offer.approval} title={offer.title} action={action} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The school's offers: what waits for a decision first. The coordination can revisit any decision; the office only reads.
 * `terms` (D143) words it for a school or a company; without it the list reads as a school.
 */
export function ReviewList({ offers, action, canReview, terms: t = clientTerms(null) }: { offers: readonly SchoolBenefit[]; action: Action; canReview: boolean; terms?: ClientTerms }) {
  const pending = offers.filter((o) => o.approval === "pending");
  const rest = offers.filter((o) => o.approval !== "pending");
  return (
    <div className="flex flex-col gap-6">
      {!canReview ? <Alert tone="info" title={`Somente ${t.theAdmin} aprova ou recusa ofertas`}>Você pode ver as ofertas das lojas. Para decidir, fale com {t.theAdmin}.</Alert> : null}
      {pending.length > 0 && canReview ? <Alert tone="warning" title={`${pending.length} ${pending.length === 1 ? "oferta aguarda" : "ofertas aguardam"} a sua decisão`}>Só depois de aprovada a oferta aparece no catálogo dos {t.students}.</Alert> : null}
      <Card aria-labelledby="aguardando">
        <CardHeader id="aguardando" title="Aguardando aprovação" />
        {pending.length === 0 ? (
          <EmptyState icon={<Ticket />} title="Nada para aprovar" reason={`Quando uma loja criar uma oferta para a ${t.org}, ela aparece aqui se a aprovação for manual.`} />
        ) : (
          <ul className="mt-2 flex flex-col divide-y divide-border">{pending.map((o) => <Offer key={o.id} offer={o} action={action} canReview={canReview} />)}</ul>
        )}
      </Card>
      {rest.length > 0 ? (
        <Card aria-labelledby="demais">
          <CardHeader id="demais" title="Demais ofertas" description="Aprovadas e recusadas. Você pode rever uma decisão." />
          <ul className="mt-2 flex flex-col divide-y divide-border">{rest.map((o) => <Offer key={o.id} offer={o} action={action} canReview={canReview} />)}</ul>
        </Card>
      ) : null}
    </div>
  );
}
