import { Pencil, Tag } from "lucide-react";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import type { StoreBenefit } from "../application/read-models";
import { discountLabel } from "../domain/describe";
import { BenefitStatusButtons } from "./benefit-status-buttons";
import { ApprovalBadge, BenefitStatusBadge, OfferRules, OfferTypeBadge } from "./offer-facts";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** One offer of the store: badges, the discount as the highlight, the key rules and the actions. */
export function StoreBenefitCard({ benefit: b, statusAction }: { benefit: StoreBenefit; statusAction: Action }) {
  const rejected = b.approval === "rejected" && b.status !== "archived";
  return (
    <Card as="li" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <ApprovalBadge approval={b.approval} />
        <BenefitStatusBadge status={b.status} />
        <OfferTypeBadge type={b.offerType} />
      </div>
      <div className="min-w-0">
        <h2 className="text-title-md break-words">{b.title}</h2>
        <p className="text-body-md text-muted-foreground">{b.schoolName}</p>
      </div>
      <p className="flex items-center gap-2 rounded-card bg-brand-soft px-3 py-2 text-headline-sm text-brand-soft-foreground">
        <Tag aria-hidden className="size-5 shrink-0" />
        {discountLabel(b.discountType, b.discountValue)}
      </p>
      <OfferRules offer={b} timeZone={b.timeZone} />
      {rejected && b.reviewNote ? (
        <Alert tone="danger" title="A instituição recusou esta oferta">
          {b.reviewNote}
        </Alert>
      ) : null}
      {b.status !== "archived" ? (
        <div className="mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          <ButtonLink href={`/parceiro/ofertas/${b.id}`} variant={rejected ? "primary" : "secondary"} size="sm" aria-label={`${rejected ? "Corrigir e reenviar" : "Editar"} ${b.title}`}>
            <Pencil aria-hidden />
            {rejected ? "Corrigir e reenviar" : "Editar"}
          </ButtonLink>
          <BenefitStatusButtons benefitId={b.id} status={b.status} title={b.title} action={statusAction} />
        </div>
      ) : null}
    </Card>
  );
}
