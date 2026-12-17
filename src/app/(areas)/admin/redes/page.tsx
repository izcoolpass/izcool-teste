import { Network, Plus } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { AdminsCell, listNetworkOverview, MembersCell, NetworkStatusBadge, ProblemsCell, type NetworkOverviewRow } from "@/modules/tenancy";
import { ButtonLink } from "@/shared/ui/button-link";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Redes" };

const columns: readonly Column<NetworkOverviewRow>[] = [
  {
    key: "name",
    header: "Rede",
    hideOnCard: true,
    cell: (n) => (
      <div className="flex min-w-0 flex-col">
        <Link href={`/admin/redes/${n.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
          {n.name}
        </Link>
        <span className="break-all text-xs text-muted-foreground">{n.slug}</span>
      </div>
    ),
  },
  { key: "admins", header: "Administração", cell: (n) => <AdminsCell emails={n.adminEmails} pendingInvites={n.pendingInvites} /> },
  { key: "units", header: "Unidades", align: "right", cell: (n) => <span className="tabular">{formatInteger(n.units)}</span> },
  { key: "members", header: "Membros ativos", align: "right", cell: (n) => <MembersCell members={n.members} memberLimit={n.memberLimit} /> },
  { key: "problems", header: "Com problema", cell: (n) => <ProblemsCell units={n.problemUnits} /> },
  { key: "status", header: "Situação", cell: (n) => <NetworkStatusBadge status={n.status} /> },
];

/** D146 - every network; the super admin creates them and their administrators here. */
export default async function NetworksPage() {
  const actor = await requireActor("admin");
  const rows = await listNetworkOverview({ accountId: actor.accountId });
  const create = (
    <ButtonLink href="/admin/redes/nova">
      <Plus aria-hidden />
      Nova rede
    </ButtonLink>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Redes" description="Uma rede reúne instituições e dá a quem a administra uma visão só delas." actions={create} />
      <DataTable
        caption="Redes cadastradas"
        columns={columns}
        rows={rows}
        rowKey={(n) => n.id}
        cardTitle={(n) => (
          <div className="flex min-w-0 flex-col">
            <Link href={`/admin/redes/${n.id}` as Route} className="text-foreground no-underline">
              {n.name}
            </Link>
            <span className="break-all text-xs font-normal text-muted-foreground">{n.slug}</span>
          </div>
        )}
        empty={<EmptyState icon={<Network />} title="Nenhuma rede cadastrada ainda" reason="Cadastre a primeira rede: a administradora recebe o convite por e-mail." action={create} />}
      />
    </div>
  );
}
