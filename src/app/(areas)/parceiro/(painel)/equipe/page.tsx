import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { counterLink, counterLinkUrl, CounterLinkCard, partnerActor, partnerLocations, partnerStaff, StaffList } from "@/modules/partners";
import { serverEnv } from "@/shared/infrastructure/env";
import { PageHeader } from "@/shared/ui/navigation";
import { accessCodeAction, createCounterLinkAction, resetPinAction, revokeDeviceAction, rotateCounterLinkAction, saveStaffAction, staffStatusAction } from "../actions";

export const metadata: Metadata = { title: "Atendentes" };

/** US6.5 — attendants identified by a 4-digit PIN at the counter; D139 — the counter link and each attendant's personal code and devices. */
export default async function StaffPage() {
  const actor = partnerActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const viewer = { accountId: actor.accountId };
  const [staff, locations, access] = await Promise.all([partnerStaff(viewer, actor.partnerId), partnerLocations(viewer, actor.partnerId), counterLink(viewer, actor.partnerId)]);
  const url = access.link ? counterLinkUrl(serverEnv().NEXT_PUBLIC_SITE_URL, access.link.code) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Atendentes" description="Quem registra descontos no balcão. Cada registro fica no nome de quem o fez." />
      <CounterLinkCard link={access.link} url={url} actions={{ create: createCounterLinkAction, rotate: rotateCounterLinkAction }} />
      <StaffList
        staff={staff}
        locations={locations}
        devices={access.devices}
        actions={{ save: saveStaffAction, pin: resetPinAction, status: staffStatusAction, code: accessCodeAction, revokeDevice: revokeDeviceAction }}
      />
    </div>
  );
}
