import { Users } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ADMIN_PAGE_SIZES, adminMembersQuery, adminSchoolMembers, MEMBER_STATUS_LABEL, MEMBER_STATUSES, MemberStatusBadge, type AdminMemberRow } from "@/modules/membership";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { columnSort, DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { Pagination } from "@/shared/ui/navigation";
import { memberSelects } from "../../../instituicao/_membros/member-filters";

const KIND_LABEL = { student: "Aluno", employee: "Funcionário" } as const;

/** D128 — the school's members for the platform admin: searched, filtered and paged in SQL (25 per page, or 50 or 100: D168), CPF masked. */
export async function AdminMemberList({ accountId, schoolId, searchParams }: { accountId: string; schoolId: string; searchParams: Record<string, string | string[] | undefined> }) {
  const parsed = adminMembersQuery.safeParse(searchParams);
  const query = parsed.success ? parsed.data : adminMembersQuery.parse({});
  const page = await adminSchoolMembers({ accountId }, schoolId, query);
  const filtered = query.q !== "" || query.status !== "" || query.foto !== "" || query.acesso !== "" || query.tipo !== "";
  const base = `/admin/instituicoes/${schoolId}`;
  const listParams = { aba: "contas", q: query.q, tipo: query.tipo, por: String(query.por), status: query.status, foto: query.foto, acesso: query.acesso, ordem: query.ordem, sentido: query.sentido };
  const hrefFor = (p: number) => `${base}?${new URLSearchParams({ ...listParams, page: String(p) })}` as Route;
  const sort = (key: string) => columnSort(base, listParams, key);
  const link = (m: AdminMemberRow) => `${base}/membros/${m.id}` as Route;
  const selects = [
    { name: "tipo", label: "Tipo", value: query.tipo, options: [{ value: "", label: "Todos" }, ...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))] },
    ...memberSelects(query),
    { name: "por", label: "Por página", value: String(query.por), className: "sm:w-32", options: ADMIN_PAGE_SIZES.map((n) => ({ value: n, label: n })) },
  ];
  const columns: readonly Column<AdminMemberRow>[] = [
    {
      key: "name",
      header: "Nome",
      sort: sort("nome"),
      hideOnCard: true,
      cell: (m) => (
        <Link href={link(m)} className="font-semibold text-foreground no-underline hover:underline">
          {m.fullName}
        </Link>
      ),
    },
    { key: "code", header: "Carteirinha", sort: sort("carteirinha"), cell: (m) => <span className="tabular font-semibold">{m.memberCode}</span> },
    { key: "cpf", header: "CPF", cell: (m) => <span className="tabular">{m.cpfMasked}</span> },
    { key: "kind", header: "Tipo", cell: (m) => KIND_LABEL[m.kind] },
    { key: "access", header: "Acesso", sort: sort("acesso"), cell: (m) => (m.activated ? <Badge tone="success">Conta ativa</Badge> : <Badge tone="neutral">Sem conta</Badge>) },
    { key: "status", header: "Situação", sort: sort("situacao"), cell: (m) => <MemberStatusBadge status={m.status} /> },
  ];

  return (
    <Card aria-labelledby="cadastros">
      <CardHeader id="cadastros" title="Alunos e funcionários" description="Abra um cadastro para ver os dados e corrigir qualquer um deles, com motivo registrado." />
      <div className="mt-4 flex flex-col gap-4">
        <FilterBar q={query.q} status={query.status} selects={selects} searchLabel="Buscar" searchPlaceholder="Nome, carteirinha, curso, turma, cargo ou setor" statuses={MEMBER_STATUSES.map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))} />
        <DataTable
          caption="Cadastros da instituição"
          columns={columns}
          rows={page.rows}
          rowKey={(m) => m.id}
          cardTitle={(m) => (
            <Link href={link(m)} className="text-foreground no-underline">
              {m.fullName}
            </Link>
          )}
          empty={
            <EmptyState
              icon={<Users />}
              title={filtered ? "Nenhum cadastro com esses filtros" : "A instituição ainda não tem cadastros"}
              reason={filtered ? "Confira o que você digitou, ou escolha “Todas” ou “Todos” nos filtros acima." : "Os membros aparecem aqui depois que a instituição os cadastra."}
            />
          }
        />
        <Pagination page={query.page} pageCount={Math.ceil(page.total / query.por)} total={page.total} hrefFor={hrefFor} noun="cadastros" />
      </div>
    </Card>
  );
}
