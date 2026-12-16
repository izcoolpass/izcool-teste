import { BellOff } from "lucide-react";
import type { Metadata, Route } from "next";
import { NpsQuestion } from "@/modules/feedback";
import { requireActor } from "@/modules/identity";
import { inboxScopeOf, InboxList, listInbox, MarkAllReadButton, NOTIFICATIONS_PAGE_SIZE, pageOf, promotionsEnabled, PushToggle, vapidPublicKey, viewerOf } from "@/modules/notifications";
import { Badge } from "@/shared/ui/badge";
import { EmptyState } from "@/shared/ui/feedback";
import Link from "next/link";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { markNotificationsReadAction, removePushSubscriptionAction, savePushSubscriptionAction } from "./actions";
import { answerNpsAction } from "./nps-action";

export const metadata: Metadata = { title: "Avisos" };

/** D145 — the active profile's notices, 20 per page: its card's notices and the account's (a delegated card only from the day the link began). */
export default async function NotificationsPage({ searchParams }: PageProps<"/carteirinha/notificacoes">) {
  const actor = await requireActor("membro");
  const page = pageOf((await searchParams).page);
  const publicKey = vapidPublicKey();
  const [inbox, promotionsOn] = await Promise.all([listInbox(inboxScopeOf(actor), page), publicKey ? promotionsEnabled(viewerOf(actor)) : true]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Avisos"
        description="O resultado do que você pediu e os recados da escola. Abrir esta página não marca nada como lido."
        actions={inbox.unread > 0 ? <Badge tone="info">{inbox.unread === 1 ? "1 não lido" : `${inbox.unread} não lidos`}</Badge> : undefined}
      />
      {publicKey ? <PushToggle publicKey={publicKey} promotionsOn={promotionsOn} save={savePushSubscriptionAction} remove={removePushSubscriptionAction} /> : null}
      {inbox.unread > 0 ? (
        <div>
          <MarkAllReadButton action={markNotificationsReadAction} />
        </div>
      ) : null}
      {inbox.items.length === 0 && inbox.total > 0 ? (
        <EmptyState
          icon={<BellOff />} title="Esta página está vazia" reason="Os avisos acabaram antes daqui."
          action={<Link href="/carteirinha/notificacoes" className="inline-flex h-11 items-center rounded-control border border-border px-4 font-display text-label-md text-foreground no-underline hover:bg-subtle">Voltar para o início da lista</Link>}
        />
      ) : inbox.items.length === 0 ? (
        <EmptyState icon={<BellOff />} title="Nenhum aviso por aqui" reason="Quando uma foto, um pedido ou a escola tiver novidade para você, o aviso aparece nesta lista." />
      ) : (
        <InboxList
          items={inbox.items}
          markRead={markNotificationsReadAction}
          answer={(item) => (item.kind === "nps_request" && !item.read ? <NpsQuestion notificationId={item.id} question={item.title} action={answerNpsAction} /> : null)}
        />
      )}
      <Pagination
        page={page}
        pageCount={Math.ceil(inbox.total / NOTIFICATIONS_PAGE_SIZE)}
        total={inbox.total}
        noun="avisos"
        nounOne="aviso"
        hrefFor={(p) => `/carteirinha/notificacoes?page=${p}` as Route}
      />
    </div>
  );
}
