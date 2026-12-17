import { BellOff } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireActor } from "@/modules/identity";
import { inboxScopeOf, InboxList, listInbox, MarkAllReadButton, NOTIFICATIONS_PAGE_SIZE, pageOf, PushToggle, vapidPublicKey } from "@/modules/notifications";
import type { Area } from "@/shared/domain/access";
import { Badge } from "@/shared/ui/badge";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import { PageHeader, Pagination } from "@/shared/ui/navigation";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D155 — the inbox of a staff area (escola, rede, parceiro): same list, mark-read and device switch as the member's, without promotions. */
export async function StaffInboxPage({ area, basePath, searchParams, actions, preferences }: {
  area: Extract<Area, "escola" | "rede" | "parceiro">;
  basePath: string;
  searchParams: Promise<{ page?: string | string[] | undefined }>;
  actions: { markRead: Action; savePush: Action; removePush: Action };
  /** D181: a card to choose which notices arrive (only the rede area passes one). */
  preferences?: ReactNode;
}) {
  const actor = await requireActor(area);
  const page = pageOf((await searchParams).page);
  const publicKey = vapidPublicKey();
  const inbox = await listInbox(inboxScopeOf(actor), page);
  const backToStart = (
    <Link href={basePath as Route} className="inline-flex h-11 items-center rounded-control border border-border px-4 font-display text-label-md text-foreground no-underline hover:bg-subtle">
      Voltar para o início da lista
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Notificações"
        description="Comunicados da plataforma e avisos desta conta. Abrir esta página não marca nada como lido."
        actions={inbox.unread > 0 ? <Badge tone="info">{inbox.unread === 1 ? "1 não lido" : `${inbox.unread} não lidos`}</Badge> : undefined}
      />
      {preferences}
      {publicKey ? <PushToggle publicKey={publicKey} promotionsOn staff save={actions.savePush} remove={actions.removePush} /> : null}
      {inbox.unread > 0 ? (
        <div>
          <MarkAllReadButton action={actions.markRead} />
        </div>
      ) : null}
      {inbox.items.length === 0 ? (
        <EmptyState
          icon={<BellOff />}
          title={inbox.total > 0 ? "Esta página está vazia" : "Nenhuma notificação por aqui"}
          reason={inbox.total > 0 ? "As notificações acabaram antes daqui." : "Quando a plataforma tiver um comunicado para você, ele aparece nesta lista."}
          {...(inbox.total > 0 ? { action: backToStart } : {})}
        />
      ) : (
        <InboxList items={inbox.items} markRead={actions.markRead} />
      )}
      <Pagination page={page} pageCount={Math.ceil(inbox.total / NOTIFICATIONS_PAGE_SIZE)} total={inbox.total} noun="notificações" nounOne="notificação" hrefFor={(p) => `${basePath}?page=${p}` as Route} />
    </div>
  );
}
