import type { Route } from "next";
import Link from "next/link";
import { MemberStatusBadge, MemberStatusDialog, type MemberRow } from "@/modules/membership";
import { memberKindWord, type ClientTerms } from "@/shared/domain/client-terms";
import type { Column, ColumnSort } from "@/shared/ui/data-table";
import { changeMemberStatusAction } from "../actions";
import { MEMBERS_HREF } from "./copy";
import { AccessBadge, PhotoBadge } from "./member-badges";

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A dependent opens their own page: the bond, and the way to remove or reactivate, live there (D144). */
export function MemberNameLink({ member: m }: { member: MemberRow }) {
  const href = (m.kind === "dependent" ? `/instituicao/dependentes/${m.id}` : `${MEMBERS_HREF}/${m.id}`) as Route;
  return <Link href={href} className="font-semibold text-foreground no-underline hover:underline">{m.fullName}</Link>;
}

/** The columns of the institution's members list (D171). */
export function memberColumns(t: ClientTerms, sort: (key: string) => ColumnSort): readonly Column<MemberRow>[] {
  return [
    { key: "name", header: "Nome", sort: sort("nome"), hideOnCard: true, cell: (m) => <MemberNameLink member={m} /> },
    {
      key: "kind",
      header: "Tipo",
      sort: sort("detalhe"),
      cell: (m) => (
        <span className="flex flex-col">
          {/* "Dependente de Fulano" already says the kind. */}
          {m.kind === "dependent" && m.detail ? null : <span>{upperFirst(memberKindWord(t, m.kind))}</span>}
          {m.detail ? <span className={m.kind === "dependent" ? undefined : "text-label-sm text-muted-foreground"}>{m.detail}</span> : null}
        </span>
      ),
    },
    { key: "code", header: "Carteirinha", sort: sort("carteirinha"), cell: (m) => <span className="tabular font-semibold">{m.memberCode}</span> },
    { key: "cpf", header: "CPF", cell: (m) => <span className="tabular">{m.cpfMasked}</span> },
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
          {m.status === "suspended" && m.kind !== "dependent" ? (
            <MemberStatusDialog memberId={m.id} memberName={m.fullName} kind={m.kind} status={m.status} only={["active"]} triggerLabel="Reativar" action={changeMemberStatusAction} terms={t} />
          ) : null}
        </div>
      ),
    },
  ];
}
