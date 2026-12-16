import { FileUp, Plus, Users } from "lucide-react";
import type { Route } from "next";
import { requireActor } from "@/modules/identity";
import { authorizeCpfSearch, CPF_SEARCH_MARKER, institutionMembersQuery, listMembers, MEMBER_KINDS, MEMBER_STATUS_LABEL, MEMBER_STATUSES, MEMBERS_PAGE_SIZE, membershipActor, membershipDeps, readCpfSearch, STATUSES_BY_KIND, type MemberKind } from "@/modules/membership";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { formatCpf, parseCpf } from "@/shared/domain/cpf";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { columnSort, DataTable } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { stashCpfSearchAction } from "../actions";
import { MEMBERS_HREF, membersTitle } from "./copy";
import { MemberNameLink, memberColumns } from "./member-columns";
import { memberSelects } from "./member-filters";
import { MemberStats } from "./member-stats";

/** In a company both registered kinds are "colaboradores" (D143), so its one option covers the two. */
function kindsFor(tipo: MemberKind | "", t: ClientTerms): readonly MemberKind[] {
  if (tipo === "") return MEMBER_KINDS;
  return t.kind === "company" && tipo !== "dependent" ? ["student", "employee"] : [tipo];
}

function kindSelect(tipo: MemberKind | "", t: ClientTerms) {
  const company = t.kind === "company";
  const registered = [...(company ? [] : [{ value: "student", label: t.Students }]), { value: "employee", label: t.Employees }];
  return { name: "tipo", label: "Tipo", value: company && tipo === "student" ? "employee" : tipo, options: [{ value: "", label: "Todos" }, ...registered, { value: "dependent", label: "Dependentes" }] };
}

/** D171 — every member of the institution in one list: students, employees and approved dependents, filtered and paginated in SQL. */
export async function MembersListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  if (!schoolId) return <EmptyState icon={<Users />} title={`Perfil sem ${t.org}`} reason={`Escolha um perfil de ${t.admin} ou ${t.staff} para ver os cadastros.`} />;
  const params = await searchParams;
  const parsed = institutionMembersQuery.safeParse(params);
  // A full CPF arrives through a short-lived cookie, never the URL (INPUT-2).
  const stashed = params.busca === CPF_SEARCH_MARKER ? await readCpfSearch(actor.accountId) : null;
  const query = { ...(parsed.success ? parsed.data : institutionMembersQuery.parse({})), ...(stashed ? { q: stashed } : {}) };
  const cpfQuery = parseCpf(query.q) !== null;
  const cpfAllowed = cpfQuery && (await authorizeCpfSearch(membershipDeps(), membershipActor(actor)));
  const page = await listMembers({ accountId: actor.accountId }, schoolId, kindsFor(query.tipo, t), query, cpfAllowed);
  const filtered = query.q !== "" || query.status !== "" || query.foto !== "" || query.acesso !== "" || query.tipo !== "";
  const urlQuery: Record<string, string> = stashed ? { busca: CPF_SEARCH_MARKER } : { q: query.q };
  const listParams = { ...urlQuery, tipo: query.tipo, status: query.status, foto: query.foto, acesso: query.acesso, ordem: query.ordem, sentido: query.sentido };
  const hrefFor = (p: number) => `${MEMBERS_HREF}?${new URLSearchParams({ ...listParams, page: String(p) })}` as Route;
  // A list already filtered by a kind registers that kind; otherwise the next page asks (a company has only one).
  const registrable = query.tipo === "student" || query.tipo === "employee" ? query.tipo : null;
  const forKind = registrable ? `?tipo=${registrable}` : "";
  const newLink = <ButtonLink href={`${MEMBERS_HREF}/novo${forKind}` as Route}><Plus aria-hidden />{t.kind === "company" ? `Cadastrar ${t.employee}` : "Cadastrar membro"}</ButtonLink>;
  const statuses = registrable && t.kind === "school" ? STATUSES_BY_KIND[registrable] : MEMBER_STATUSES;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={membersTitle(t)}
        actions={
          <>
            <ButtonLink href={`${MEMBERS_HREF}/importar${forKind}` as Route} variant="secondary"><FileUp aria-hidden />Importar planilha</ButtonLink>
            {newLink}
          </>
        }
      />
      <MemberStats counts={page.counts} terms={t} />
      {cpfQuery && !cpfAllowed ? (
        <Alert tone="warning" title="Busca por CPF pausada por alguns minutos">
          Foram muitas buscas por CPF seguidas. Enquanto isso, busque pelo nome ou pelo código da carteirinha.
        </Alert>
      ) : null}
      <FilterBar
        q={stashed ? formatCpf(stashed) : query.q}
        stashCpf={stashCpfSearchAction}
        status={query.status}
        selects={[kindSelect(query.tipo, t), ...memberSelects(query)]}
        searchLabel="Buscar"
        searchPlaceholder={t.kind === "company" ? "Nome, carteirinha, cargo, setor ou CPF" : "Nome, carteirinha, turma, cargo ou CPF"}
        statuses={statuses.map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))}
      />
      <DataTable
        caption={`${membersTitle(t)} da ${t.org}`}
        columns={memberColumns(t, (key) => columnSort(MEMBERS_HREF, listParams, key))}
        rows={page.rows}
        rowKey={(m) => m.id}
        cardTitle={(m) => <MemberNameLink member={m} />}
        empty={
          <EmptyState
            icon={<Users />}
            title={filtered ? "Nenhum cadastro com esses filtros" : "Nenhum cadastro ainda"}
            reason={filtered ? "Confira o nome ou digite o CPF completo. Você também pode escolher “Todas” ou “Todos” nos filtros acima." : "Cadastre a primeira pessoa para ela receber a carteirinha."}
            action={filtered ? undefined : newLink}
          />
        }
      />
      <Pagination page={query.page} pageCount={Math.ceil(page.total / MEMBERS_PAGE_SIZE)} total={page.total} hrefFor={hrefFor} noun="cadastros" />
    </div>
  );
}
