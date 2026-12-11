import { Users } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ADMIN_MEMBERS_PAGE_SIZE, adminSchoolMembers, listMembersQuery, MEMBER_STATUS_LABEL, MEMBER_STATUSES, MemberStatusBadge, type AdminMemberRow } from "@/modules/membership";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { FilterBar } from "@/shared/ui/filter-bar";
import { Pagination } from "@/shared/ui/navigation";

const KIND_LABEL = { student: "Aluno", employee: "Funcionário" } as const;

/** D128 — the school's members for the platform admin: search by name or card code, 25 per page (in SQL), CPF masked. */
export async function AdminMemberList({ accountId, schoolId, searchParams }: { accountId: string; schoolId: string; searchParams: Record<string, string | string[] | undefined> }) {
  const parsed = listMembersQuery.safeParse(searchParams);
  const query = parsed.success ? parsed.data : listMembersQuery.parse({});
  const page = await adminSchoolMembers({ accountId }, schoolId, query);
  const filtered = query.q !== "" || query.status !== "" || query.foto !== "" || query.acesso !== "";
  const base = `/admin/escolas/${schoolId}`;
  const hrefFor = (p: number) => `${base}?${new URLSearchParams({ q: query.q, status: query.status, foto: query.foto, acesso: query.acesso, ordem: query.ordem, sentido: query.sentido, page: String(p) })}` as Route;
  const link = (m: AdminMemberRow) => `${base}/membros/${m.id}` as Route;
  const columns: readonly Column<AdminMemberRow>[] = [
    {
      key: "name",
      header: "Nome",
      hideOnCard: true,
      cell: (m) => (
        <Link href={link(m)} className="font-semibold text-foreground no-underline hover:underline">
          {m.fullName}
        </Link>
      ),
    },
    { key: "code", header: "Carteirinha", cell: (m) => <span className="tabular font-semibold">{m.memberCode}</span> },
    { key: "cpf", header: "CPF", cell: (m) => <span className="tabular">{m.cpfMasked}</span> },
    { key: "kind", header: "Tipo", cell: (m) => KIND_LABEL[m.kind] },
    { key: "access", header: "Acesso", cell: (m) => (m.activated ? <Badge tone="success">Conta ativa</Badge> : <Badge tone="neutral">Sem conta</Badge>) },
    { key: "status", header: "Situação", cell: (m) => <MemberStatusBadge status={m.status} /> },
  ];

  return (
    <Card aria-labelledby="cadastros">
      <CardHeader id="cadastros" title="Alunos e funcionários" description="Abra um cadastro para ver os dados e corrigir qualquer um deles, com motivo registrado." />
      <div className="mt-4 flex flex-col gap-4">
        <FilterBar q={query.q} status={query.status} searchLabel="Buscar por nome ou código da carteirinha" statuses={MEMBER_STATUSES.map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))} />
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
              reason={filtered ? "Confira o nome ou o código, ou escolha “Todas” em Situação." : "Os membros aparecem aqui depois que a instituição os cadastra."}
            />
          }
        />
        <Pagination page={query.page} pageCount={Math.ceil(page.total / ADMIN_MEMBERS_PAGE_SIZE)} total={page.total} hrefFor={hrefFor} noun="cadastros" />
      </div>
    </Card>
  );
}
