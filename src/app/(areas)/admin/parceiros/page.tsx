import { CirclePause, Store } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { listPartners, listPartnersQuery, PARTNER_ADMIN_TARGETS, PARTNER_STATUS_LABEL, PARTNERS_PAGE_SIZE, type PartnerRow, type PartnerStatus } from "@/modules/partners";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import { StatusReasonDialog } from "@/shared/ui/status-reason-dialog";
import { changePartnerStatusAction } from "../actions";

export const metadata: Metadata = { title: "Parceiros" };

const TONE: Record<PartnerStatus, BadgeTone> = { pending: "info", active: "success", paused: "warning", blocked: "danger" };

const columns: readonly Column<PartnerRow>[] = [
  { key: "name", header: "Loja", hideOnCard: true, cell: (p) => (
      <Link href={`/admin/parceiros/${p.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
        {p.tradeName}
      </Link>
    ),
  },
  { key: "category", header: "Categoria", cell: (p) => p.category },
  { key: "schools", header: "Instituições", align: "right", cell: (p) => formatInteger(p.schools) },
  { key: "redemptions", header: "Validações (30 dias)", align: "right", cell: (p) => formatInteger(p.redemptions30d) },
  { key: "status", header: "Situação", cell: (p) => <Badge tone={TONE[p.status]}>{PARTNER_STATUS_LABEL[p.status]}</Badge> },
];

/** Stitch 4 — US1.2: pausing or blocking a store stops it at every counter at once. */
export default async function PartnersPage({ searchParams }: PageProps<"/admin/parceiros">) {
  const actor = await requireActor("admin");
  const parsed = listPartnersQuery.safeParse(await searchParams);
  const query = parsed.success ? parsed.data : listPartnersQuery.parse({});
  const page = await listPartners({ accountId: actor.accountId }, query);
  const filtered = query.q !== "" || query.status !== "";
  const hrefFor = (p: number) => `/admin/parceiros?${new URLSearchParams({ q: query.q, status: query.status, page: String(p) })}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Parceiros" description="Diretório global de lojas. Só loja ativa valida no balcão e aparece no catálogo dos alunos." />
      <StatGrid columns={4}>
        <StatCard label="Ativas" value={formatInteger(page.counts.active)} />
        <StatCard label="Aguardando" value={formatInteger(page.counts.pending)} />
        <StatCard label="Pausadas" value={formatInteger(page.counts.paused)} />
        <StatCard label="Bloqueadas" value={formatInteger(page.counts.blocked)} />
      </StatGrid>
      <FilterBar q={query.q} status={query.status} searchLabel="Buscar loja" statuses={Object.entries(PARTNER_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
      <DataTable
        caption="Lojas parceiras"
        columns={columns}
        rows={page.rows}
        rowKey={(p) => p.id}
        cardTitle={(p) => (
          <Link href={`/admin/parceiros/${p.id}` as Route} className="text-foreground no-underline">
            {p.tradeName}
          </Link>
        )}
        actions={(p) => (
          <StatusReasonDialog
            triggerLabel="Alterar situação"
            title="Alterar situação da loja"
            description={p.tradeName}
            icon={<CirclePause />}
            statuses={PARTNER_ADMIN_TARGETS[p.status].map((s) => ({ value: s, label: PARTNER_STATUS_LABEL[s] }))}
            fields={{ partnerId: p.id }}
            action={changePartnerStatusAction}
            successMessage="Situação da loja atualizada."
            warning={<p className="rounded-card bg-subtle p-3 text-body-md">Pausada ou bloqueada, a loja deixa de validar descontos no balcão e some do catálogo dos alunos na hora.</p>}
          />
        )}
        empty={
          <EmptyState
            icon={<Store />}
            title={filtered ? "Nenhuma loja com esses filtros" : "Nenhuma loja parceira ainda"}
            reason={filtered ? "Tente outro nome ou escolha “Todas” em Situação, nos filtros acima." : "As lojas entram pelo convite das instituições, no painel de cada instituição."}
          />
        }
      />
      <Pagination page={query.page} pageCount={Math.ceil(page.total / PARTNERS_PAGE_SIZE)} total={page.total} hrefFor={hrefFor} noun="lojas" />
    </div>
  );
}
