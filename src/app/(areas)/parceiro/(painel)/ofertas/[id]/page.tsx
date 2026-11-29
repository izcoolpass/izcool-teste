import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { BenefitForm, offerOwner, storeBenefits } from "@/modules/offers";
import { Alert } from "@/shared/ui/alert";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { updateBenefitAction } from "../../actions";

export const metadata: Metadata = { title: "Editar oferta" };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditOfferPage({ params }: PageProps<"/parceiro/ofertas/[id]">) {
  const actor = offerOwner(await requireActor("parceiro"));
  const { id } = await params;
  if (!actor.partnerId || !ID.test(id)) notFound();
  const [benefit] = await storeBenefits({ accountId: actor.accountId }, actor.partnerId, id);
  if (!benefit || benefit.status === "archived") notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Editar oferta" description={benefit.title} back={<BackLink href="/parceiro/ofertas">Ofertas</BackLink>} />
      {benefit.approval === "rejected" && benefit.reviewNote ? (
        <Alert tone="danger" title="A instituição recusou esta oferta">{benefit.reviewNote} Ajuste e salve para enviá-la de novo.</Alert>
      ) : null}
      <BenefitForm benefit={benefit} partnerships={[]} action={updateBenefitAction} />
    </div>
  );
}
