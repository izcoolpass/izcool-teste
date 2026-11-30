import { Search, Store, Ticket } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { ScrollChips } from "@/shared/ui/scroll-chips";
import type { CatalogBenefit, CatalogFilters } from "../application/read-models";
import { dateTimeLabel, discountLabel, offerRuleLabel, offerTiming } from "../domain/describe";
import { OfferTypeBadge } from "./offer-facts";

export interface CategoryChip {
  id: string;
  name: string;
}

const href = (filters: CatalogFilters): Route => {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.category) query.set("categoria", filters.category);
  const text = query.toString();
  return (text ? `/carteirinha/beneficios?${text}` : "/carteirinha/beneficios") as Route;
};

/** Search and category chips as plain links and a GET form: no script needed to filter. */
function Filters({ filters, categories }: { filters: CatalogFilters; categories: readonly CategoryChip[] }) {
  const chips = [{ id: "", name: "Todas" }, ...categories].map((c) => ({ key: c.id || "todas", href: href({ ...filters, category: c.id }), label: c.name, active: filters.category === c.id }));
  return (
    <div className="flex flex-col gap-3">
      <form method="get" role="search" className="flex gap-2">
        {filters.category ? <input type="hidden" name="categoria" value={filters.category} /> : null}
        <label className="relative flex-1">
          <span className="sr-only">Buscar loja ou benefício</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
          <input name="q" type="search" defaultValue={filters.q} maxLength={60} placeholder="Buscar loja ou benefício" className="h-11 w-full rounded-control border border-border bg-card pr-3 pl-10 text-[15px] outline-none focus:border-focus" />
        </label>
        <button type="submit" className="min-h-11 rounded-control bg-brand px-4 text-label-md font-semibold text-white">Buscar</button>
      </form>
      <ScrollChips label="Categorias" chips={chips} />
    </div>
  );
}

function Highlight({ offer }: { offer: CatalogBenefit }) {
  const timing = offerTiming(offer.startsAt, offer.endsAt);
  if (timing === "scheduled" && offer.startsAt) return <Badge tone="warning">Começa em {dateTimeLabel(offer.startsAt, offer.timeZone)}</Badge>;
  if ((offer.offerType === "relampago" || offer.offerType === "evento") && offer.endsAt) return <Badge tone="warning">Até {dateTimeLabel(offer.endsAt, offer.timeZone)}</Badge>;
  if (offer.offerType === "aniversario") return <Badge tone="info">No mês do seu aniversário</Badge>;
  if (offer.offerType === "primeira_visita") return <Badge tone="info">Na sua primeira visita</Badge>;
  const rule = offerRuleLabel(offer, offer.timeZone);
  return rule ? <Badge tone="info">{rule}</Badge> : null;
}

/**
 * US7.2 — the catalog of the member's card(s); D140: with more than one school, each offer names its school.
 * `scope` (D143) names whose partners these are: "da sua escola", "da sua empresa", "das suas instituições".
 */
export function CatalogList({ offers, filters, categories, scope, showSchool = false }: { offers: readonly CatalogBenefit[]; filters: CatalogFilters; categories: readonly CategoryChip[]; scope: string; showSchool?: boolean }) {
  const filtered = filters.q !== "" || filters.category !== "";
  return (
    <div className="flex flex-col gap-5">
      <Filters filters={filters} categories={categories} />
      {offers.length === 0 ? (
        <EmptyState
          zeca={!filtered}
          icon={<Ticket />}
          title={filtered ? "Nenhum benefício com esses filtros" : "Nenhum benefício por enquanto"}
          reason={filtered ? "Tente outra palavra ou escolha “Todas” nas categorias." : `Quando as lojas parceiras ${scope} publicarem benefícios, eles aparecem aqui.`}
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {offers.map((o) => (
            <li key={o.id}>
              <Card className="h-full">
                <Link href={`/carteirinha/beneficios/${o.id}` as Route} className="flex h-full min-h-11 flex-col gap-3 no-underline">
                  <div className="flex items-center gap-3">
                    <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-control bg-white ring-1 ring-border">
                      {o.partner.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private logo checked per request; the optimizer would cache it for everyone
                        <img src={o.partner.logoUrl} alt="" className="size-full object-contain p-1" />
                      ) : (
                        <Store aria-hidden className="size-5 text-subtle-foreground" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{o.partner.tradeName}</p>
                      <p className="text-body-md text-muted-foreground">{o.partner.category}</p>
                      {showSchool ? <p className="truncate text-body-md text-muted-foreground">{o.schoolName}</p> : null}
                    </div>
                  </div>
                  <p className="text-title-md text-foreground">{o.title}</p>
                  <p className="font-semibold text-brand-text">{discountLabel(o.discountType, o.discountValue)}</p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    {o.offerType !== "permanente" ? <OfferTypeBadge type={o.offerType} /> : null}
                    <Highlight offer={o} />
                  </div>
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
