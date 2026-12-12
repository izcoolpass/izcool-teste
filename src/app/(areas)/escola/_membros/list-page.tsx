import { FileUp, Plus, Users } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { authorizeCpfSearch, CPF_SEARCH_MARKER, listMembers, listMembersQuery, MEMBER_STATUS_LABEL, MEMBERS_PAGE_SIZE, MemberStatusBadge, MemberStatusDialog, membershipActor, membershipDeps, readCpfSearch, STATUSES_BY_KIND, type MemberRow, type RegistrableKind } from "@/modules/membership";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { formatCpf, parseCpf } from "@/shared/domain/cpf";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { columnSort, DataTable, type Column, type ColumnSort } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { Meter, StatCard, StatGrid } from "@/shared/ui/stats";
import { changeMemberStatusAction, stashCpfSearchAction } from "../actions";
import { memberArea } from "./copy";
import { AccessBadge, PhotoBadge } from "./member-badges";
import { memberSelects } from "./member-filters";

function columnsFor(kind: RegistrableKind, t: ClientTerms, sort: (key: string) => ColumnSort): readonly Column<MemberRow>[] {
  const { base, detailHeader } = memberArea(kind, t);
  return [
    {
      key: "name",
      header: "Nome",
      sort: sort("nome"),
      hideOnCard: true,
      cell: (m) => (
        <Link href={`${base}/${m.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
          {m.fullName}
        </Link>
      ),
    },
    { key: "code", header: "Carteirinha", sort: sort("carteirinha"), cell: (m) => <span className="tabular font-semibold">{m.memberCode}</span> },
    { key: "cpf", header: "CPF", cell: (m) => <span className="tabular">{m.cpfMasked}</span> },
    { key: "detail", header: detailHeader, sort: sort("detalhe"), cell: (m) => m.detail ?? "—" },
    { key: "photo", header: "Foto", sort: sort("foto"), cell: (m) => <PhotoBadge state={m.photo} /> },
    { key: "access", header: "Acesso", sort: sort("acesso"), cell: (m) => <AccessBadge activated={m.activated} /> },
    {
      key: "status",
      header: "Situação",
      sort: sort("situacao"),
      cell: (m) => (
        <div className="flex flex-wrap items-center justify-end gap-2 @[600px]:justify-start">
          <MemberStatusBadge status={m.status} />
          {/* Reactivation is always a manual, audited action — imports never do it. */}
          {m.status === "suspended" ? (
            <MemberStatusDialog memberId={m.id} memberName={m.fullName} kind={kind} status={m.status} only={["active"]} triggerLabel="Reativar" action={changeMemberStatusAction} terms={t} />
          ) : null}
        </div>
      ),
    },
  ];
}

/** Stitch 10 / 14 — the school's registry of one kind, filtered and paginated in SQL. */
export async function MembersListPage({ kind, searchParams }: { kind: RegistrableKind; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  const copy = memberArea(kind, t);
  if (!schoolId) return <EmptyState icon={<Users />} title={`Perfil sem ${t.org}`} reason={`Escolha um perfil de ${t.admin} ou ${t.staff} para ver os cadastros.`} />;
  const params = await searchParams;
  const parsed = listMembersQuery.safeParse(params);
  // A full CPF arrives through a short-lived cookie, never the URL (INPUT-2).
  const stashed = params.busca === CPF_SEARCH_MARKER ? await readCpfSearch(actor.accountId) : null;
  const query = { ...(parsed.success ? parsed.data : listMembersQuery.parse({})), ...(stashed ? { q: stashed } : {}) };
  const cpfQuery = parseCpf(query.q) !== null;
  const cpfAllowed = cpfQuery && (await authorizeCpfSearch(membershipDeps(), membershipActor(actor)));
  const page = await listMembers({ accountId: actor.accountId }, schoolId, kind, query, cpfAllowed);
  const filtered = query.q !== "" || query.status !== "" || query.foto !== "" || query.acesso !== "";
  const urlQuery: Record<string, string> = stashed ? { busca: CPF_SEARCH_MARKER } : { q: query.q };
  const listParams = { ...urlQuery, status: query.status, foto: query.foto, acesso: query.acesso, ordem: query.ordem, sentido: query.sentido };
  const hrefFor = (p: number) => `${copy.base}?${new URLSearchParams({ ...listParams, page: String(p) })}` as Route;
  const newHref = `${copy.base}/novo` as Route;
  const { counts } = page;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={copy.title}
        actions={
          <>
            <ButtonLink href={`${copy.base}/importar` as Route} variant="secondary"><FileUp aria-hidden />Importar planilha</ButtonLink>
            <ButtonLink href={newHref}><Plus aria-hidden />{copy.newLabel}</ButtonLink>
          </>
        }
      />
      <StatGrid columns={3}>
        <StatCard label={`${copy.title} ativos`} value={formatInteger(counts.active)} hint={`${formatInteger(counts.all)} cadastrados no total`} />
        <StatCard label="Com acesso ativo" value={formatInteger(counts.activated)} hint={`dos ${formatInteger(counts.active)} ativos`} />
        <StatCard
          label="Limite do plano"
          value={`${formatInteger(counts.schoolActive)} / ${formatInteger(counts.memberLimit)}`}
          hint={<Meter label={`Membros ativos da ${t.org}`} value={counts.schoolActive} max={counts.memberLimit} tone={counts.schoolActive >= counts.memberLimit * 0.9 ? "warning" : "brand"} />}
        />
      </StatGrid>
      {cpfQuery && !cpfAllowed ? (
        <Alert tone="warning" title="Busca por CPF pausada por alguns minutos">
          Foram muitas buscas por CPF seguidas. Enquanto isso, busque pelo nome ou pelo código da carteirinha.
        </Alert>
      ) : null}
      <FilterBar q={stashed ? formatCpf(stashed) : query.q} stashCpf={stashCpfSearchAction} status={query.status} selects={memberSelects(query)} searchLabel={copy.search} searchPlaceholder={copy.searchHint} statuses={STATUSES_BY_KIND[kind].map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))} />
      <DataTable
        caption={`${copy.title} da ${t.org}`}
        columns={columnsFor(kind, t, (key) => columnSort(copy.base, listParams, key))}
        rows={page.rows}
        rowKey={(m) => m.id}
        cardTitle={(m) => <Link href={`${copy.base}/${m.id}` as Route} className="text-foreground no-underline">{m.fullName}</Link>}
        empty={
          <EmptyState
            icon={<Users />}
            title={filtered ? "Nenhum cadastro com esses filtros" : `Nenhum ${copy.singular} cadastrado ainda`}
            reason={filtered ? "Confira o nome ou digite o CPF completo. Você também pode escolher “Todas” ou “Todos” em Situação, Foto e Acesso." : `Cadastre o primeiro ${copy.singular} para ele receber a carteirinha.`}
            action={filtered ? undefined : <ButtonLink href={newHref}>{copy.newLabel}</ButtonLink>}
          />
        }
      />
      <Pagination page={query.page} pageCount={Math.ceil(page.total / MEMBERS_PAGE_SIZE)} total={page.total} hrefFor={hrefFor} noun="cadastros" />
    </div>
  );
}
