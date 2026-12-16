import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { catalogDetail, CatalogDetailView, memberCards, openedHit } from "@/modules/offers";
import { metricCounter } from "@/shared/infrastructure/privileged-metrics";
import { BackLink, PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Benefício" };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** US7.2 — one benefit: its rules in words, the store, where it is and how to reach it. */
export default async function BenefitPage({ params }: PageProps<"/carteirinha/beneficios/[id]">) {
  const actor = await requireActor("membro");
  const cards = memberCards(actor);
  const { id } = await params;
  if (!ID.test(id)) notFound();
  const offer = await catalogDetail({ accountId: actor.accountId }, cards, id);
  if (!offer) notFound();
  // D174/D157: support mode is not the person opening it.
  if (!actor.impersonation) metricCounter.count([openedHit(actor.accountId, id)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={offer.partner.tradeName} description="Benefício para a sua carteirinha." back={<BackLink href="/carteirinha/beneficios">Benefícios</BackLink>} />
      <CatalogDetailView offer={offer} />
    </div>
  );
}
