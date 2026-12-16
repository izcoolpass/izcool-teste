import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { offerOwner, offerPartnerships, parseStoreOfferFilters, StoreBenefitList, storeBenefits } from "@/modules/offers";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import { benefitStatusAction } from "../actions";

export const metadata: Metadata = { title: "Ofertas" };

const NOTICE = {
  "criada=publicada": { tone: "success", title: "Oferta criada", text: "Ela já aparece no catálogo da instituição." },
  "criada=aguardando": { tone: "info", title: "Oferta enviada para a instituição", text: "A instituição aprova as ofertas antes de elas aparecerem no catálogo. Você vê a resposta aqui." },
  "salva=ok": { tone: "success", title: "Oferta salva", text: "As mudanças já valem." },
  "salva=aguardando": { tone: "info", title: "Oferta salva e enviada de novo para a instituição", text: "Ela volta ao catálogo quando a instituição aprovar." },
} as const;

/** US7.1 — the store's offers, one list for every school it serves. */
export default async function StoreOffersPage({ searchParams }: PageProps<"/parceiro/ofertas">) {
  const actor = offerOwner(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const viewer = { accountId: actor.accountId };
  const params = await searchParams;
  const key = Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).find((entry): entry is keyof typeof NOTICE => entry in NOTICE);
  const [benefits, partnerships] = await Promise.all([storeBenefits(viewer, actor.partnerId), offerPartnerships(viewer, actor.partnerId)]);
  const notice = key ? NOTICE[key] : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Ofertas"
        description="Os descontos que a loja dá em cada instituição parceira. Em instituições com aprovação manual, a oferta só aparece no catálogo depois que a instituição aprova."
        actions={partnerships.length > 0 ? <ButtonLink href="/parceiro/ofertas/nova"><Plus aria-hidden />Nova oferta</ButtonLink> : undefined}
      />
      {notice ? <Alert tone={notice.tone} title={notice.title}>{notice.text}</Alert> : null}
      <StoreBenefitList benefits={benefits} statusAction={benefitStatusAction} canCreate={partnerships.length > 0} filters={parseStoreOfferFilters(params)} />
    </div>
  );
}
