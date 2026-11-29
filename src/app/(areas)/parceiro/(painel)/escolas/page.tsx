import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { partnerActor, partnerProfile, storePartnerships, StorePartnershipList } from "@/modules/partners";
import { PageHeader } from "@/shared/ui/navigation";
import { partnershipAction } from "../actions";

export const metadata: Metadata = { title: "Instituições parceiras" };

/** US6.2 — the schools that invited the store; a new invite from an existing store must be accepted (V04). */
export default async function StoreSchoolsPage() {
  const actor = partnerActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const viewer = { accountId: actor.accountId };
  const [partnerships, profile] = await Promise.all([storePartnerships(viewer, actor.partnerId), partnerProfile(viewer, actor.partnerId)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Instituições parceiras" description="As escolas e empresas que convidaram a loja para atender os alunos e colaboradores delas." />
      <StorePartnershipList partnerships={partnerships} action={partnershipAction} storeName={profile?.tradeName ?? "a loja"} />
    </div>
  );
}
