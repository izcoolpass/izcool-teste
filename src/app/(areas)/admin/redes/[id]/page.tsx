import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { inviteStatuses, NetworkAdminsCard, networkAdminDetail, networkChanges, networkHealth, NetworkStatusBadge, NetworkStats, NetworkUnitsCard, PendingInvitations, pendingRoleInvitations, RenameNetworkDialog, toNetworkChangeEntry } from "@/modules/tenancy";
import { Alert } from "@/shared/ui/alert";
import { ChangeHistoryCard } from "@/shared/ui/change-history";
import { formatDate } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { resendRoleInvitationAction, revokeInviteAction } from "../../actions";
import { addNetworkAdminAction, correctNetworkAdminEmailAction, removeNetworkAdminAction, renameNetworkAction, resendNetworkInviteAction } from "../actions";

export const metadata: Metadata = { title: "Rede" };

export default async function NetworkDetailPage({ params, searchParams }: PageProps<"/admin/redes/[id]">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const network = await networkAdminDetail({ accountId: actor.accountId }, id.data);
  if (!network) notFound();
  const invites = new Map((await inviteStatuses(network.adminRows.map((a) => a.accountId))).map((i) => [i.accountId, i]));
  const viewer = { accountId: actor.accountId };
  const [pending, health, changes] = await Promise.all([pendingRoleInvitations(viewer, "network", network.id), networkHealth(viewer, network.id), networkChanges(viewer, network.id)]);
  const activeAdmins = network.adminRows.filter((a) => a.accountStatus === "active").length;
  const pendingInvites = network.adminRows.filter((a) => a.accountStatus === "invited").length + pending.filter((p) => !p.expired).length;
  const justCreated = (await searchParams).criada === "1";

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/redes">Redes</BackLink>
      <PageHeader
        title={network.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <NetworkStatusBadge status={network.status} />
            <span className="text-muted-foreground">{network.slug} · criada em {formatDate(network.createdAt)}</span>
          </span>
        }
        actions={<RenameNetworkDialog networkId={network.id} name={network.name} action={renameNetworkAction} />}
      />
      {justCreated ? (
        <Alert tone="success" title="Rede cadastrada">
          O convite da administradora foi para a fila de envio. Acompanhe a entrega abaixo.
        </Alert>
      ) : null}
      <NetworkStats health={health} admins={activeAdmins} pendingInvites={pendingInvites} />
      <NetworkUnitsCard units={health.units} />
      <NetworkAdminsCard
        networkId={network.id}
        admins={network.adminRows}
        invites={invites}
        actions={{ add: addNetworkAdminAction, remove: removeNetworkAdminAction, resend: resendNetworkInviteAction, correctEmail: correctNetworkAdminEmailAction, cancel: revokeInviteAction }}
      >
        <PendingInvitations scope="network" scopeId={network.id} invitations={pending} resend={resendRoleInvitationAction} cancel={revokeInviteAction} />
      </NetworkAdminsCard>
      <ChangeHistoryCard
        id="mudancas" title="Mudanças recentes" description="As últimas 10 mudanças da rede e das instituições dela, da mais recente para a mais antiga."
        entries={changes.map(toNetworkChangeEntry)} empty="Nenhuma mudança registrada ainda."
      />
    </div>
  );
}
