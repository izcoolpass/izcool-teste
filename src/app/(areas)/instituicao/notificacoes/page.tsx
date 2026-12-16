import type { Metadata } from "next";
import { StaffInboxPage } from "../../../_shell/staff-inbox-page";
import { markNotificationsReadAction, removePushSubscriptionAction, savePushSubscriptionAction } from "./actions";

export const metadata: Metadata = { title: "Notificações" };

export default function Page({ searchParams }: PageProps<"/instituicao/notificacoes">) {
  return <StaffInboxPage area="escola" basePath="/instituicao/notificacoes" searchParams={searchParams} actions={{ markRead: markNotificationsReadAction, savePush: savePushSubscriptionAction, removePush: removePushSubscriptionAction }} />;
}
