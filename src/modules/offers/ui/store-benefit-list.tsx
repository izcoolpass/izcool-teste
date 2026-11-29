import { SearchX, Ticket } from "lucide-react";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import type { SelectOption } from "@/shared/ui/select-field";
import type { StoreBenefit } from "../application/read-models";
import { filterStoreBenefits, hasOfferFilters, NO_OFFER_FILTERS, type StoreOfferFilters } from "../domain/store-filter";
import { StoreBenefitCard } from "./store-benefit-card";
import { StoreOfferFilterBar } from "./store-offer-filter-bar";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function schoolOptions(benefits: readonly StoreBenefit[]): SelectOption[] {
  const byId = new Map(benefits.map((b) => [b.partnershipId, b.schoolName]));
  return [...byId].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

/** The store's own offers as a grid of cards, filtered by the URL's `q`, `status` and `escola`. */
export function StoreBenefitList({ benefits, statusAction, canCreate, filters = NO_OFFER_FILTERS }: { benefits: readonly StoreBenefit[]; statusAction: Action; canCreate: boolean; filters?: StoreOfferFilters }) {
  if (benefits.length === 0) {
    return (
      <EmptyState
        zeca
        icon={<Ticket />}
        title="Nenhuma oferta ainda"
        reason={canCreate ? "Crie a primeira oferta para a instituição parceira." : "Aceite o convite de uma instituição em Instituições parceiras para poder criar ofertas."}
      />
    );
  }
  const shown = filterStoreBenefits(benefits, filters);
  const total = benefits.length;
  return (
    <div className="flex flex-col gap-4">
      <StoreOfferFilterBar initial={filters} schools={schoolOptions(benefits)} />
      <p aria-live="polite" className="text-body-md text-muted-foreground">
        {hasOfferFilters(filters) ? `${shown.length} de ${total} ${total === 1 ? "oferta" : "ofertas"}` : `${total} ${total === 1 ? "oferta" : "ofertas"}`}
      </p>
      {shown.length === 0 ? (
        <EmptyState icon={<SearchX />} title="Nenhuma oferta com esses filtros" reason="Tente outro título ou escolha “Todas” em Situação e Instituição." />
      ) : (
        <ul aria-label="Ofertas da loja" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((b) => (
            <StoreBenefitCard key={b.id} benefit={b} statusAction={statusAction} />
          ))}
        </ul>
      )}
    </div>
  );
}
