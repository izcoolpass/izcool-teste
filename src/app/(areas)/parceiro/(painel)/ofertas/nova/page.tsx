import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { BenefitForm, offerOwner, offerPartnerships } from "@/modules/offers";
import { Alert } from "@/shared/ui/alert";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createBenefitAction } from "../../actions";

export const metadata: Metadata = { title: "Nova oferta" };

export default async function NewOfferPage() {
  const actor = offerOwner(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const partnerships = await offerPartnerships({ accountId: actor.accountId }, actor.partnerId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Nova oferta" description="Escolha a instituição, o tipo e as regras. Em instituições com aprovação manual, a oferta espera a resposta da instituição." back={<BackLink href="/parceiro/ofertas">Ofertas</BackLink>} />
      {partnerships.length === 0 ? (
        <Alert tone="warning" title="Nenhuma instituição com parceria ativa">Aceite o convite de uma instituição em Instituições parceiras para criar ofertas.</Alert>
      ) : (
        <BenefitForm benefit={null} partnerships={partnerships} action={createBenefitAction} />
      )}
    </div>
  );
}
