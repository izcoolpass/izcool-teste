import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { catalog, CatalogList, memberCards } from "@/modules/offers";
import { partnerCategories } from "@/modules/partners";
import { PageHeader } from "@/shared/ui/navigation";
import { wardFirstName } from "../_copy";

export const metadata: Metadata = { title: "Benefícios" };

const query = z.object({
  q: z.string().trim().max(60).catch(""),
  categoria: z.string().regex(/^[a-z0-9_]{2,40}$/).catch(""),
});

/** US7.2 — the benefits of the stores partnered with the school of the active card. */
export default async function BenefitsPage({ searchParams }: PageProps<"/carteirinha/beneficios">) {
  const actor = await requireActor("membro");
  const cards = memberCards(actor);
  if (cards.length === 0) notFound();
  const params = query.parse(Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
  const child = wardFirstName(actor);
  const viewer = { accountId: actor.accountId };
  const [offers, categories] = await Promise.all([catalog(viewer, cards, { q: params.q, category: params.categoria }), partnerCategories(viewer)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Benefícios" description={child ? `Descontos das lojas parceiras da escola de ${child}. Mostre a carteirinha no balcão para usar.` : `Descontos das lojas parceiras ${new Set(cards.map((c) => c.schoolId)).size > 1 ? "das suas escolas" : "da sua escola"}. Mostre a carteirinha no balcão para usar.`} />
      <CatalogList showSchool={new Set(offers.map((o) => o.schoolName)).size > 1} offers={offers} filters={{ q: params.q, category: params.categoria }} categories={categories} />
    </div>
  );
}
