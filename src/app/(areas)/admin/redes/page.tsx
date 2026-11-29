import { Network, Plus } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { listNetworks, NetworkStatusBadge, type NetworkRow } from "@/modules/tenancy";
import { ButtonLink } from "@/shared/ui/button-link";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Redes" };

const columns: readonly Column<NetworkRow>[] = [
  {
    key: "name",
    header: "Rede",
    hideOnCard: true,
    cell: (n) => (
      <Link href={`/admin/redes/${n.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
        {n.name}
      </Link>
    ),
  },
  { key: "slug", header: "Identificador", cell: (n) => n.slug },
  { key: "units", header: "Unidades", align: "right", cell: (n) => <span className="tabular">{formatInteger(n.units)}</span> },
  { key: "admins", header: "Administradores", align: "right", cell: (n) => <span className="tabular">{formatInteger(n.admins)}</span> },
  { key: "status", header: "Situação", cell: (n) => <NetworkStatusBadge status={n.status} /> },
];

/** D146 - every network; the super admin creates them and their administrators here. */
export default async function NetworksPage() {
  const actor = await requireActor("admin");
  const rows = await listNetworks({ accountId: actor.accountId });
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
          <Link href={`/admin/redes/${n.id}` as Route} className="text-foreground no-underline">
            {n.name}
          </Link>
        )}
        empty={<EmptyState icon={<Network />} title="Nenhuma rede cadastrada ainda" reason="Cadastre a primeira rede: a administradora recebe o convite por e-mail." action={create} />}
      />
    </div>
  );
}
