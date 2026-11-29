import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { NetworkForm } from "@/modules/tenancy";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createNetworkAction } from "../actions";

export const metadata: Metadata = { title: "Nova rede" };

/** D146 - the network and its first administrator are born together. */
export default async function NewNetworkPage() {
  await requireActor("admin");
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/redes">Redes</BackLink>
      <PageHeader title="Nova rede" description="A rede e a primeira pessoa administradora nascem juntas, numa operação só." />
      <NetworkForm action={createNetworkAction} />
    </div>
  );
}
