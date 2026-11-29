import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { LocationDialog, LocationList, parseLocationSearch, partnerActor, partnerLocations } from "@/modules/partners";
import { PageHeader } from "@/shared/ui/navigation";
import { removeLocationAction, saveLocationAction } from "../actions";

export const metadata: Metadata = { title: "Endereços" };

/** US6.4 — where the store serves, with opening hours. `?q=` searches name, street, bairro and city. */
export default async function LocationsPage({ searchParams }: PageProps<"/parceiro/enderecos">) {
  const actor = partnerActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const q = parseLocationSearch(await searchParams);
  const locations = await partnerLocations({ accountId: actor.accountId }, actor.partnerId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Endereços"
        description="Quem tem a carteirinha vê o endereço e os horários de cada unidade da loja."
        actions={<LocationDialog location={null} action={saveLocationAction} first={locations.length === 0} />}
      />
      <LocationList locations={locations} save={saveLocationAction} remove={removeLocationAction} q={q} />
    </div>
  );
}
