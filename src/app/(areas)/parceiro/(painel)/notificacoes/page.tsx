import type { Metadata } from "next";
import { StaffInboxPage } from "../../../../_shell/staff-inbox-page";
import { markNotificationsReadAction, removePushSubscriptionAction, savePushSubscriptionAction } from "../../notificacoes/actions";

export const metadata: Metadata = { title: "Notificações" };

export default function Page({ searchParams }: PageProps<"/parceiro/notificacoes">) {
  return <StaffInboxPage area="parceiro" basePath="/parceiro/notificacoes" searchParams={searchParams} actions={{ markRead: markNotificationsReadAction, savePush: savePushSubscriptionAction, removePush: removePushSubscriptionAction }} />;
}
