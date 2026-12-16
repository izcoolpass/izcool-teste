import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { counterActor, storeCodeDeps, storeCodeStatus } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { counterLink, counterLinkUrl, CounterLinkCard, partnerActor, partnerLocations, partnerStaff, StaffList, StoreCodeCard } from "@/modules/partners";
import { serverEnv } from "@/shared/infrastructure/env";
import { PageHeader } from "@/shared/ui/navigation";
import { createCounterLinkAction, resetPinAction, revokeDeviceAction, rotateCounterLinkAction, saveStaffAction, showStaffPinAction, staffStatusAction, storeCodeAction } from "../actions";

export const metadata: Metadata = { title: "Atendentes" };

/** US6.5 — attendants identified by a 4-digit PIN at the counter; D139/D159 — the counter link, the store code and the store's devices. */
export default async function StaffPage() {
  const session = await requireActor("parceiro");
  const actor = partnerActor(session);
  if (!actor.partnerId) notFound();
  const viewer = { accountId: actor.accountId };
  const [staff, locations, access, code] = await Promise.all([
    partnerStaff(viewer, actor.partnerId),
    partnerLocations(viewer, actor.partnerId),
    counterLink(viewer, actor.partnerId),
    storeCodeStatus(storeCodeDeps(), counterActor(session)),
  ]);
  const url = access.link ? counterLinkUrl(serverEnv().NEXT_PUBLIC_SITE_URL, access.link.code) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Atendentes" description="Quem registra descontos no balcão. Cada registro fica no nome de quem o fez." />
      <CounterLinkCard link={access.link} url={url} actions={{ create: createCounterLinkAction, rotate: rotateCounterLinkAction }} />
      <StoreCodeCard setAt={code.success ? code.data.setAt : null} devices={access.devices} actions={{ generate: storeCodeAction, revoke: revokeDeviceAction }} />
      <StaffList staff={staff} locations={locations} actions={{ save: saveStaffAction, pin: resetPinAction, showPin: showStaffPinAction, status: staffStatusAction }} />
    </div>
  );
}
