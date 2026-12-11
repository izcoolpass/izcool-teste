import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { AdminMemberPage } from "../application/read-models";
import type { ListMembersQuery, MemberStatus, RegistrableKind } from "../domain/member";
import { maskedCpfOf } from "./cpf-crypto";
import { memberListSql } from "./member-queries";

export const ADMIN_MEMBERS_PAGE_SIZE = 25;

/**
 * D128 — the members of ONE school as the platform admin sees them: name, card code and masked CPF.
 * Searched, filtered and sorted like the school's own list (`memberListSql`) and paginated in SQL (the window count rides on the page rows).
 * Dependents are not listed: they are not registered by the school.
 */
export async function adminSchoolMembers(viewer: SessionIdentity, schoolId: string, query: ListMembersQuery): Promise<AdminMemberPage> {
  // No CPF search here: an empty digest never matches.
  const list = memberListSql(query, "");
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; full_name: string; member_code: string; kind: RegistrableKind; status: MemberStatus; cpf_ciphertext: string; activated: boolean; total: number }>(sql`
      select m.id, m.full_name, m.member_code, m.kind, m.status, m.cpf_ciphertext, m.account_id is not null as activated,
             count(*) over ()::int as total
        from app.members m ${list.joins}
       where m.school_id = ${schoolId} and m.kind in ('student', 'employee') ${list.where}
       order by ${list.order}
       limit ${ADMIN_MEMBERS_PAGE_SIZE} offset ${(query.page - 1) * ADMIN_MEMBERS_PAGE_SIZE}`),
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    rows: rows.map((r) => ({
      id: r.id, fullName: r.full_name, memberCode: r.member_code, kind: r.kind, status: r.status, cpfMasked: maskedCpfOf(r.cpf_ciphertext), activated: r.activated,
    })),
  };
}
