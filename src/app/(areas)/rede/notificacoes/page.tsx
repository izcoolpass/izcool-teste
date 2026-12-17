import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { ALL_NOTICES_ON, networkNoticeActor, networkNoticePrefs, NetworkNoticePrefsCard } from "@/modules/tenancy";
import { StaffInboxPage } from "../../../_shell/staff-inbox-page";
import { markNotificationsReadAction, removePushSubscriptionAction, saveNetworkNoticePrefsAction, savePushSubscriptionAction } from "./actions";

export const metadata: Metadata = { title: "Notificações" };

export default async function Page({ searchParams }: PageProps<"/rede/notificacoes">) {
  const who = networkNoticeActor(await requireActor("rede"));
  const prefs = who.networkId ? await networkNoticePrefs(who, who.networkId) : ALL_NOTICES_ON;
  return (
    <StaffInboxPage
      area="rede" basePath="/rede/notificacoes" searchParams={searchParams}
      actions={{ markRead: markNotificationsReadAction, savePush: savePushSubscriptionAction, removePush: removePushSubscriptionAction }}
      preferences={<NetworkNoticePrefsCard prefs={prefs} action={saveNetworkNoticePrefsAction} />}
    />
  );
}
