import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { catalog, CatalogList, memberCards, searchHits } from "@/modules/offers";
import { partnerCategories } from "@/modules/partners";
import { clientTerms, INSTITUTION } from "@/shared/domain/client-terms";
import { metricCounter } from "@/shared/infrastructure/privileged-metrics";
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
  const t = clientTerms(actor.profile.clientKind);
  const schools = new Set(cards.map((c) => c.schoolId));
  const kinds = new Set(actor.profiles.flatMap((p) => (p.kind === "card" && schools.has(p.schoolId) ? [p.clientKind] : [])));
  const scope = child ? `da ${t.org} de ${child}` : schools.size > 1 ? `das suas ${kinds.size > 1 ? INSTITUTION.many : t.orgs}` : `da sua ${t.org}`;
  const [offers, categories] = await Promise.all([catalog(viewer, cards, { q: params.q, category: params.categoria }), partnerCategories(viewer)]);
  // D174/D157: support mode is not the person searching.
  if (!actor.impersonation) metricCounter.count(searchHits({ accountId: actor.accountId, schoolId: cards[0]!.schoolId }, { q: params.q, category: params.categoria }, offers.length, categories));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Benefícios" description={`Descontos das lojas parceiras ${scope}. Mostre a carteirinha no balcão para usar.`} />
      <CatalogList scope={scope} showSchool={schools.size > 1} offers={offers} filters={{ q: params.q, category: params.categoria }} categories={categories} />
    </div>
  );
}
