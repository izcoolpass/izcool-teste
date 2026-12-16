import { Building2, Plus } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { listNetworks, listSchools, listSchoolsQuery, NO_NETWORK, PAGE_SIZE, SCHOOL_STATUS_LABEL, SchoolStatusBadge, type SchoolRow } from "@/modules/tenancy";
import { ButtonLink } from "@/shared/ui/button-link";
import { columnSort, DataTable, type Column, type ColumnSort } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { CLIENT_KIND_LABEL } from "@/shared/domain/client-terms";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { Meter, StatCard, StatGrid } from "@/shared/ui/stats";

export const metadata: Metadata = { title: "Instituições" };

const SORT_LABEL = { nome: "Nome", prefixo: "Prefixo", membros: "Mais membros" };

const columnsFor = (sort: (key: string) => ColumnSort): readonly Column<SchoolRow>[] => [
  {
    key: "name",
    header: "Instituição",
    sort: sort("nome"),
    hideOnCard: true,
    cell: (s) => (
      <Link href={`/admin/instituicoes/${s.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
        {s.name}
      </Link>
    ),
  },
  { key: "kind", header: "Tipo", cell: (s) => CLIENT_KIND_LABEL[s.kind] },
  { key: "city", header: "Cidade", cell: (s) => (s.city ? `${s.city}${s.state ? `, ${s.state}` : ""}` : "—") },
  { key: "prefix", header: "Prefixo", sort: sort("prefixo"), cell: (s) => <span className="tabular font-semibold">{s.prefix}</span> },
  { key: "network", header: "Rede", cell: (s) => s.networkName ?? "Independente" },
  {
    key: "members",
    header: "Membros",
    sort: sort("membros"),
    cell: (s) => (
      <div className="flex min-w-32 flex-col gap-1">
        <span className="tabular text-xs">
          {formatInteger(s.members)} / {formatInteger(s.memberLimit)}
        </span>
        <Meter label={`Membros de ${s.name}`} value={s.members} max={s.memberLimit} tone={s.members >= s.memberLimit * 0.9 ? "warning" : "brand"} />
      </div>
    ),
  },
  { key: "status", header: "Situação", cell: (s) => <SchoolStatusBadge status={s.status} /> },
];

/** Stitch 2 — every tenant, filtered and paginated in SQL. */
export default async function SchoolsPage({ searchParams }: PageProps<"/admin/instituicoes">) {
  const actor = await requireActor("admin");
  const parsed = listSchoolsQuery.safeParse(await searchParams);
  const query = parsed.success ? parsed.data : listSchoolsQuery.parse({});
  const viewer = { accountId: actor.accountId };
  const [page, networks] = await Promise.all([listSchools(viewer, query), listNetworks(viewer)]);
  const filtered = query.q !== "" || query.status !== "" || query.tipo !== "" || query.rede !== "";
  const listParams = { q: query.q, status: query.status, tipo: query.tipo, rede: query.rede, ordem: query.ordem, sentido: query.sentido };
  const hrefFor = (p: number) => `/admin/instituicoes?${new URLSearchParams({ ...listParams, page: String(p) })}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Instituições"
        description="Cada instituição é um cliente isolado. Cadastrar uma já convida o primeiro responsável."
        actions={
          <ButtonLink href="/admin/instituicoes/nova">
            <Plus aria-hidden />
            Cadastrar instituição
          </ButtonLink>
        }
      />
      <StatGrid columns={3}>
        <StatCard label="Instituições" value={formatInteger(page.counts.total)} hint={`${formatInteger(page.counts.active)} ativas · ${formatInteger(page.counts.trial)} em teste`} />
        <StatCard label="Membros ativos" value={formatInteger(page.counts.members)} />
        <StatCard label="Capacidade contratada" value={formatInteger(page.counts.capacity)} hint="Soma dos limites das instituições ativas e em teste" />
      </StatGrid>
      <FilterBar
        q={query.q}
        status={query.status}
        searchLabel="Buscar"
        searchPlaceholder="Nome, cidade, prefixo ou identificador"
        selects={[
          { name: "tipo", label: "Tipo", value: query.tipo, options: [{ value: "", label: "Todos" }, ...Object.entries(CLIENT_KIND_LABEL).map(([value, label]) => ({ value, label }))] },
          { name: "rede", label: "Rede", value: query.rede, options: [{ value: "", label: "Todas" }, { value: NO_NETWORK, label: "Independente" }, ...networks.map((n) => ({ value: n.id, label: n.name }))] },
          { name: "ordem", label: "Ordenar por", value: query.ordem, className: "sm:hidden", options: Object.entries(SORT_LABEL).map(([value, label]) => ({ value, label })) },
        ]}
        statuses={Object.entries(SCHOOL_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
      />
      <DataTable
        caption="Instituições cadastradas"
        columns={columnsFor((key) => columnSort("/admin/instituicoes", listParams, key))}
        rows={page.rows}
        rowKey={(s) => s.id}
        cardTitle={(s) => (
          <Link href={`/admin/instituicoes/${s.id}` as Route} className="text-foreground no-underline">
            {s.name}
          </Link>
        )}
        empty={
          <EmptyState
            icon={<Building2 />}
            title={filtered ? "Nenhuma instituição com esses filtros" : "Nenhuma instituição cadastrada ainda"}
            reason={filtered ? "Tente outro nome ou escolha “Todas” ou “Todos” nos filtros acima." : "Cadastre a primeira instituição: o responsável recebe o convite por e-mail."}
            action={filtered ? undefined : <ButtonLink href="/admin/instituicoes/nova">Cadastrar instituição</ButtonLink>}
          />
        }
      />
      <Pagination page={query.page} pageCount={Math.ceil(page.total / PAGE_SIZE)} total={page.total} hrefFor={hrefFor} noun="instituições" />
    </div>
  );
}
