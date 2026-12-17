import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { parseCpf } from "@/shared/domain/cpf";
import { likePattern } from "@/shared/infrastructure/db/like";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { DependentMemberDetail, MemberDetail, MemberPage, MemberRow, PhotoState } from "../application/read-models";
import { PAGE_SIZE, type ListMembersQuery, type MemberKind, type MemberSortKey, type MemberStatus, type PhotoFilter, type RegistrableKind } from "../domain/member";
import { maskEmail } from "@/modules/guardianship";
import { cpfProtector, maskedCpfOf } from "./cpf-crypto";
import { erasedAtInSchool } from "./privileged-erasure-lookup";

/**
 * Read side of membership, as the viewer's own session (RLS decides visibility) AND filtered by the
 * viewer's school explicitly. One round trip per screen, joins instead of per-row queries.
 */

const n = (v: unknown) => Number(v ?? 0);

type RowRecord = {
  id: string; kind: MemberKind; full_name: string; member_code: string; cpf_ciphertext: string; status: MemberStatus;
  valid_until: string | null; activated: boolean; photo: PhotoState; detail: string | null;
};

const PHOTO_EXPR = sql`coalesce(p.status::text, 'missing')`;
const DETAIL_EXPR = sql`nullif(case when m.kind = 'student' then concat_ws(' · ', sd.course, sd.class_group)
              when m.kind = 'dependent' then 'Dependente de ' || holder.full_name
              else concat_ws(' · ', ed.job_title, ed.department) end, '')`;

const SELECT_ROW = sql`
  m.id, m.kind, m.full_name, m.member_code, m.cpf_ciphertext, m.status, m.valid_until::text as valid_until,
  m.account_id is not null as activated, ${PHOTO_EXPR} as photo, ${DETAIL_EXPR} as detail`;

const PHOTO_JOIN = sql`
  -- The photo as staff see it: an approved one in force wins, then one pending, then the last rejection.
  left join lateral (
    select ph.status from app.member_photos ph
     where ph.member_id = m.id and ph.status <> 'draft' and (ph.is_current or ph.status = 'rejected')
     order by (ph.status = 'approved') desc, ph.is_current desc, ph.created_at desc
     limit 1
  ) p on true`;

const DETAIL_JOINS = sql`
  left join app.student_details sd on sd.member_id = m.id
  left join app.employee_details ed on ed.member_id = m.id
  left join app.dependent_links dl on dl.member_id = m.id
  left join app.members holder on holder.id = dl.holder_member_id`;

const JOIN_DETAILS = sql`${PHOTO_JOIN} ${DETAIL_JOINS}`;

const FROM_MEMBERS = sql`from app.members m ${JOIN_DETAILS}`;

const PHOTO_FILTER_STATE: Record<PhotoFilter, PhotoState> = { ausente: "missing", pendente: "pending", aprovada: "approved", recusada: "rejected" };

/** Whitelisted ORDER BY fragments: the URL picks a key, never SQL text. Photo ascends in PHOTO_FILTERS order. */
const SORT_SQL: Record<MemberSortKey, SQL> = {
  nome: sql`m.full_name`,
  carteirinha: sql`m.member_code`,
  detalhe: DETAIL_EXPR,
  foto: sql`case ${PHOTO_EXPR} when 'missing' then 0 when 'pending' then 1 when 'approved' then 2 else 3 end`,
  acesso: sql`(m.account_id is not null)`,
  situacao: sql`m.status`,
};

/**
 * Joins, extra WHERE terms (each starting with ` and`) and ORDER BY of a members list over `app.members m`.
 * Photo and details are joined only when the search, a filter or the sort reads them.
 */
export function memberListSql(query: ListMembersQuery, cpfDigest: string): { joins: SQL; where: SQL; order: SQL } {
  const pattern = likePattern(query.q);
  const filters: SQL[] = [];
  if (query.q !== "") {
    filters.push(sql`(m.full_name ilike ${pattern} or m.member_code ilike ${pattern} or m.cpf_digest = ${cpfDigest}
      or sd.course ilike ${pattern} or sd.class_group ilike ${pattern} or ed.job_title ilike ${pattern} or ed.department ilike ${pattern} or holder.full_name ilike ${pattern})`);
  }
  if (query.status !== "") filters.push(sql`m.status::text = ${query.status}`);
  if (query.foto !== "") filters.push(sql`${PHOTO_EXPR} = ${PHOTO_FILTER_STATE[query.foto]}`);
  if (query.acesso !== "") filters.push(query.acesso === "ativado" ? sql`m.account_id is not null` : sql`m.account_id is null`);
  const needsPhoto = query.foto !== "" || query.ordem === "foto";
  const needsDetail = query.q !== "" || query.ordem === "detalhe";
  return {
    joins: sql`${needsPhoto ? PHOTO_JOIN : sql.empty()} ${needsDetail ? DETAIL_JOINS : sql.empty()}`,
    where: sql.join(filters.map((f) => sql` and ${f}`)),
    order: sql`${SORT_SQL[query.ordem]} ${query.sentido === "desc" ? sql`desc` : sql`asc`} nulls last, m.full_name, m.id`,
  };
}

const toRow = (r: RowRecord): MemberRow => ({
  id: r.id, kind: r.kind, fullName: r.full_name, memberCode: r.member_code, cpfMasked: maskedCpfOf(r.cpf_ciphertext), status: r.status,
  validUntil: r.valid_until, activated: r.activated, photo: r.photo, detail: r.detail,
});

/** A dependent is a member only while the institution's approval stands; requests wait in Moderação (D171). */
const LISTED = sql`(m.kind <> 'dependent' or exists (select 1 from app.dependent_links l where l.member_id = m.id and l.status = 'approved'))`;

/**
 * `searchCpf`: the caller already spent the CPF-probe budget (`authorizeCpfSearch`). Only then is a
 * full, valid CPF in the search box matched by its digest — the only way to search a sealed column.
 * The page's 20 ids are picked first (filter, sort, count, joining photo/details only when the search,
 * a filter or the sort needs them); the full row is then built for those 20 only.
 */
export async function listMembers(viewer: SessionIdentity, schoolId: string, kinds: readonly MemberKind[], query: ListMembersQuery, searchCpf: boolean): Promise<MemberPage> {
  const cpf = searchCpf ? parseCpf(query.q) : null;
  const cpfDigest = cpf ? cpfProtector.digest(cpf) : "";
  const list = memberListSql(query, cpfDigest);
  return withUserTransaction(viewer, async (tx) => {
    const [rows, counts, [school]] = await Promise.all([
      tx.execute<RowRecord & { total: number }>(sql`
      with page as (
        select m.id, count(*) over ()::int as total, row_number() over (order by ${list.order}) as pos
          from app.members m ${list.joins}
         where m.school_id = ${schoolId} and m.kind::text in ${[...kinds]} and ${LISTED} ${list.where}
         order by pos
         limit ${PAGE_SIZE} offset ${(query.page - 1) * PAGE_SIZE}
      )
      select ${SELECT_ROW}, page.total
        from page join app.members m on m.id = page.id
        ${JOIN_DETAILS}
       order by page.pos`),
      tx.execute<{ kind: MemberKind; all: number; active: number; activated: number }>(sql`
      select m.kind, count(*)::int as "all", count(*) filter (where m.status = 'active')::int as active,
             count(*) filter (where m.status = 'active' and m.account_id is not null)::int as activated
        from app.members m where m.school_id = ${schoolId} and ${LISTED}
       group by m.kind`),
      tx.execute<{ member_limit: number }>(sql`select member_limit from app.schools where id = ${schoolId}`),
    ]);
    const of = (kind: MemberKind) => {
      const c = counts.find((r) => r.kind === kind);
      return { all: n(c?.all), active: n(c?.active), activated: n(c?.activated) };
    };
    const [student, employee, dependent] = [of("student"), of("employee"), of("dependent")];
    return {
      rows: rows.map(toRow),
      total: n(rows[0]?.total),
      counts: { student, employee, dependent, memberLimit: n(school?.member_limit), schoolActive: student.active + employee.active },
    };
  });
}

type DetailRecord = RowRecord & {
  kind: RegistrableKind; cpf_digest: string; birth_date: string; email: string | null; phone: string | null; created_at: string; login_email: string | null;
  closed_at: string | null; enrollment_code: string | null; course: string | null; class_group: string | null;
  job_title: string | null; department: string | null;
};

async function detailRow(viewer: SessionIdentity, schoolId: string, memberId: string, kindFilter: SQL): Promise<DetailRecord | undefined> {
  const [r] = await withUserTransaction(viewer, (tx) =>
    tx.execute<DetailRecord>(sql`
      select ${SELECT_ROW}, m.cpf_digest, m.birth_date::text as birth_date, m.email::text as email, m.phone, acc.email::text as login_email,
             m.created_at::text as created_at, m.closed_at::text as closed_at,
             sd.enrollment_code, sd.course, sd.class_group, ed.job_title, ed.department
      ${FROM_MEMBERS}
      left join app.accounts acc on acc.id = m.account_id
       where m.id = ${memberId} and m.school_id = ${schoolId} and ${kindFilter}`),
  );
  return r;
}

async function toDetail(schoolId: string, r: DetailRecord): Promise<MemberDetail> {
  return {
    ...toRow(r),
    kind: r.kind, birthDate: r.birth_date, email: r.email, loginEmailMasked: r.login_email ? maskEmail(r.login_email) : null, phone: r.phone, createdAt: r.created_at, closedAt: r.closed_at,
    enrollmentCode: r.enrollment_code, course: r.course, classGroup: r.class_group, jobTitle: r.job_title, department: r.department,
    previouslyErasedAt: await erasedAtInSchool(schoolId, r.cpf_digest),
  };
}

/** `kind` null: either registrable kind (the platform admin opens a card without knowing its kind). Dependents never match. */
export async function memberDetail(viewer: SessionIdentity, schoolId: string, kind: RegistrableKind | null, memberId: string): Promise<MemberDetail | null> {
  const r = await detailRow(viewer, schoolId, memberId, sql`m.kind in ('student', 'employee') and (${kind}::text is null or m.kind::text = ${kind}::text)`);
  return r ? toDetail(schoolId, r) : null;
}

/** D144: the same card data for a dependent of the school (null for any other kind or another school's id). */
export async function dependentMemberDetail(viewer: SessionIdentity, schoolId: string, memberId: string): Promise<DependentMemberDetail | null> {
  const r = await detailRow(viewer, schoolId, memberId, sql`m.kind = 'dependent'`);
  return r ? { ...(await toDetail(schoolId, r)), kind: "dependent" as const } : null;
}

export interface ImportJobRow {
  id: string;
  mode: "upsert" | "full_sync";
  filename: string | null;
  createdAt: string;
  created: number;
  updated: number;
  reactivated: number;
  suspended: number;
  failed: number;
  author: string | null;
}

/** The school's latest imports of one kind (US3.3: every job is recorded). */
export async function recentImports(viewer: SessionIdentity, schoolId: string, kind: RegistrableKind): Promise<ImportJobRow[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; mode: ImportJobRow["mode"]; filename: string | null; created_at: string; created: number; updated: number; reactivated: number; suspended: number; failed: number; author: string | null }>(sql`
      select j.id, j.mode, j.filename, j.created_at::text as created_at, j.created, j.updated, j.reactivated, j.suspended, j.failed, a.full_name as author
        from app.import_jobs j left join app.accounts a on a.id = j.created_by
       where j.school_id = ${schoolId} and j.kind = ${kind}::app.import_kind and j.status = 'applied'
       order by j.created_at desc limit 5`),
  );
  return rows.map((r) => ({
    id: r.id, mode: r.mode, filename: r.filename, createdAt: r.created_at, created: n(r.created), updated: n(r.updated),
    reactivated: n(r.reactivated), suspended: n(r.suspended), failed: n(r.failed), author: r.author,
  }));
}
