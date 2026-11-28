import { formatAddress, mapsSearchUrl } from "@/shared/domain/address";
import { Globe, MapPin, Navigation, MessageCircle, Phone, Store } from "lucide-react";
import type { ReactNode } from "react";
import { formatBrPhone, whatsappLink } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import type { CatalogDetail, CatalogLocation } from "../application/read-models";
import { dateTimeLabel, offerTiming } from "../domain/describe";
import { OFFER_TYPE_HELP } from "../domain/types";
import { OfferFacts, OfferTypeBadge } from "./offer-facts";

const DAYS = [["mon", "Seg"], ["tue", "Ter"], ["wed", "Qua"], ["thu", "Qui"], ["fri", "Sex"], ["sat", "Sáb"], ["sun", "Dom"]] as const;

function hours(location: CatalogLocation): string {
  const open = DAYS.filter(([d]) => location.openingHours[d]?.length);
  return open.length === 0 ? "Horário não informado" : open.map(([d, label]) => `${label} ${location.openingHours[d]![0]!.join("–")}`).join(" · ");
}

function ContactLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-body-md font-semibold text-brand-text [&_svg]:size-4">
      {icon}
      {children}
    </a>
  );
}

/** US7.2 — one offer with its rules in words and how to reach the store. Contact data is public business information. */
export function CatalogDetailView({ offer }: { offer: CatalogDetail }) {
  const timing = offerTiming(offer.startsAt, offer.endsAt);
  const p = offer.partner;
  return (
    <div className="flex flex-col gap-5">
      {timing === "scheduled" && offer.startsAt ? <Alert tone="warning" title={`Começa em ${dateTimeLabel(offer.startsAt, offer.timeZone)}`}>Ainda não dá para usar. Volte nessa data.</Alert> : null}
      <Card aria-labelledby="oferta">
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-control bg-white ring-1 ring-border">
            {p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- private logo checked per request; the optimizer would cache it for everyone
              <img src={p.logoUrl} alt="" className="size-full object-contain p-1" />
            ) : (
              <Store aria-hidden className="size-6 text-subtle-foreground" />
            )}
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{p.tradeName}</p>
            <p className="text-body-md text-muted-foreground">{p.category} · {offer.schoolName}</p>
          </div>
        </div>
        <h2 id="oferta" className="mt-4 text-title-md">{offer.title}</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <OfferTypeBadge type={offer.offerType} />
        </div>
        <p className="mt-2 text-body-md text-muted-foreground">{OFFER_TYPE_HELP[offer.offerType]}</p>
        <div className="mt-4"><OfferFacts offer={offer} timeZone={offer.timeZone} /></div>
        {offer.description ? <p className="mt-4 text-body-md">{offer.description}</p> : null}
        {offer.terms ? <p className="mt-3 text-body-md text-muted-foreground">Condições: {offer.terms}</p> : null}
        <p className="mt-4 rounded-card bg-subtle p-3 text-body-md">Para usar, mostre a carteirinha ou diga o seu código no balcão. O atendente confere a sua foto.</p>
      </Card>
      <Card aria-labelledby="loja">
        <CardHeader id="loja" title="Onde e como falar com a loja" />
        {offer.partnerDescription ? <p className="mt-2 text-body-md">{offer.partnerDescription}</p> : null}
        <ul className="mt-3 flex flex-col gap-3">
          {offer.locations.map((l) => {
            const address = formatAddress({ street: l.address, number: l.streetNumber, complement: l.complement, neighborhood: l.neighborhood, city: l.city, state: l.state });
            return (
              <li key={l.id} className="flex items-start gap-2 text-body-md [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle-foreground">
                <MapPin aria-hidden />
                <span>
                  <span className="font-semibold">{l.label}</span> — {address}
                  <span className="block text-label-sm text-muted-foreground">{hours(l)}</span>
                  <a href={mapsSearchUrl(address)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-text [&_svg]:mt-0 [&_svg]:text-brand-text">
                    <Navigation aria-hidden />
                    Como chegar<span className="sr-only"> a {l.label} (abre em nova aba)</span>
                  </a>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap gap-x-5">
          {offer.phone ? <ContactLink href={`tel:${offer.phone}`} icon={<Phone aria-hidden />}>{formatBrPhone(offer.phone)}</ContactLink> : null}
          {offer.whatsapp ? <ContactLink href={whatsappLink(offer.whatsapp)} icon={<MessageCircle aria-hidden />}>WhatsApp</ContactLink> : null}
          {offer.instagram ? <ContactLink href={`https://instagram.com/${offer.instagram}`} icon={<Globe aria-hidden />}>@{offer.instagram}</ContactLink> : null}
          {offer.website ? <ContactLink href={offer.website} icon={<Globe aria-hidden />}>Site</ContactLink> : null}
        </div>
      </Card>
    </div>
  );
}
