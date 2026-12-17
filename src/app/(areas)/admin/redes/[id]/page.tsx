import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { inviteStatuses, NetworkAdminsCard, networkAdminDetail, NetworkStatusBadge, PendingInvitations, pendingRoleInvitations, RenameNetworkDialog, SchoolStatusBadge } from "@/modules/tenancy";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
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
  const pending = await pendingRoleInvitations({ accountId: actor.accountId }, "network", network.id);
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
      <Card aria-labelledby="unidades">
        <CardHeader id="unidades" title="Unidades" description="Para ligar ou desligar uma instituição desta rede, use o campo Rede ao cadastrar ou editar a instituição." />
        {network.schools.length === 0 ? (
          <p className="mt-3 text-body-md text-muted-foreground">Nenhuma instituição nesta rede ainda.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {network.schools.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <Link href={`/admin/instituicoes/${s.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
                  {s.name}
                </Link>
                <SchoolStatusBadge status={s.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <NetworkAdminsCard
        networkId={network.id}
        admins={network.adminRows}
        invites={invites}
        actions={{ add: addNetworkAdminAction, remove: removeNetworkAdminAction, resend: resendNetworkInviteAction, correctEmail: correctNetworkAdminEmailAction, cancel: revokeInviteAction }}
      >
        <PendingInvitations scope="network" scopeId={network.id} invitations={pending} resend={resendRoleInvitationAction} cancel={revokeInviteAction} />
      </NetworkAdminsCard>
    </div>
  );
}
