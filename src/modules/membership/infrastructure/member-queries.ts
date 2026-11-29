import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { parseCpf } from "@/shared/domain/cpf";
import { likePattern } from "@/shared/infrastructure/db/like";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { DependentMemberDetail, MemberDetail, MemberPage, MemberRow, PhotoState } from "../application/read-models";
import { PAGE_SIZE, type ListMembersQuery, type MemberStatus, type RegistrableKind } from "../domain/member";
import { cpfProtector, maskedCpfOf } from "./cpf-crypto";
import { erasedAtInSchool } from "./privileged-erasure-lookup";

/**
 * Read side of membership, as the viewer's own session (RLS decides visibility) AND filtered by the
 * viewer's school explicitly. One round trip per screen, joins instead of per-row queries.
 */

const n = (v: unknown) => Number(v ?? 0);

type RowRecord = {
  id: string; full_name: string; member_code: string; cpf_ciphertext: string; status: MemberStatus;
  valid_until: string | null; activated: boolean; photo: PhotoState; detail: string | null;
};

const SELECT_ROW = sql`
  m.id, m.full_name, m.member_code, m.cpf_ciphertext, m.status, m.valid_until::text as valid_until,
  m.account_id is not null as activated, coalesce(p.status::text, 'missing') as photo,
  nullif(case when m.kind = 'student' then concat_ws(' · ', sd.course, sd.class_group)
              else concat_ws(' · ', ed.job_title, ed.department) end, '') as detail`;

const JOIN_DETAILS = sql`
  -- The photo as staff see it: an approved one in force wins, then one pending, then the last rejection.
  left join lateral (
    select ph.status from app.member_photos ph
     where ph.member_id = m.id and ph.status <> 'draft' and (ph.is_current or ph.status = 'rejected')
     order by (ph.status = 'approved') desc, ph.is_current desc, ph.created_at desc
     limit 1
  ) p on true
  left join app.student_details sd on sd.member_id = m.id
  left join app.employee_details ed on ed.member_id = m.id`;

const FROM_MEMBERS = sql`from app.members m ${JOIN_DETAILS}`;

const toRow = (r: RowRecord): MemberRow => ({
  id: r.id, fullName: r.full_name, memberCode: r.member_code, cpfMasked: maskedCpfOf(r.cpf_ciphertext), status: r.status,
  validUntil: r.valid_until, activated: r.activated, photo: r.photo, detail: r.detail,
});

/**
 * `searchCpf`: the caller already spent the CPF-probe budget (`authorizeCpfSearch`). Only then is a
 * full, valid CPF in the search box matched by its digest — the only way to search a sealed column.
 * The page's 20 ids are picked first (filter, sort, count on `members` alone); photo and details are
 * joined for those 20 only, so the cost does not grow with the size of the school.
 */
export async function listMembers(viewer: SessionIdentity, schoolId: string, kind: RegistrableKind, query: ListMembersQuery, searchCpf: boolean): Promise<MemberPage> {
  const cpf = searchCpf ? parseCpf(query.q) : null;
  const cpfDigest = cpf ? cpfProtector.digest(cpf) : "";
  const pattern = likePattern(query.q);
  return withUserTransaction(viewer, async (tx) => {
    const [rows, [c]] = await Promise.all([
      tx.execute<RowRecord & { total: number }>(sql`
      with page as (
        select m.id, m.full_name, count(*) over ()::int as total
          from app.members m
         where m.school_id = ${schoolId} and m.kind = ${kind}::app.member_kind
           and (${query.q} = '' or m.full_name ilike ${pattern} or m.member_code ilike ${pattern} or m.cpf_digest = ${cpfDigest})
           and (${query.status} = '' or m.status::text = ${query.status})
         order by m.full_name, m.id
         limit ${PAGE_SIZE} offset ${(query.page - 1) * PAGE_SIZE}
      )
      select ${SELECT_ROW}, page.total
        from page join app.members m on m.id = page.id
        ${JOIN_DETAILS}
       order by page.full_name, page.id`),
      tx.execute<Record<string, unknown>>(sql`
      select count(*) filter (where kind = ${kind}::app.member_kind) as all_kind,
             count(*) filter (where kind = ${kind}::app.member_kind and status = 'active') as active,
             count(*) filter (where kind = ${kind}::app.member_kind and status = 'active' and account_id is not null) as activated,
             count(*) filter (where kind = ${kind}::app.member_kind and status = 'suspended') as suspended,
             count(*) filter (where kind = ${kind}::app.member_kind and status in ('cancelled', 'graduated', 'dismissed')) as closed,
             count(*) filter (where kind in ('student', 'employee') and status = 'active') as school_active,
             (select member_limit from app.schools where id = ${schoolId}) as member_limit
        from app.members where school_id = ${schoolId}`),
    ]);
    return {
      rows: rows.map(toRow),
      total: n(rows[0]?.total),
      counts: { all: n(c?.all_kind), active: n(c?.active), activated: n(c?.activated), suspended: n(c?.suspended), closed: n(c?.closed), memberLimit: n(c?.member_limit), schoolActive: n(c?.school_active) },
    };
  });
}

type DetailRecord = RowRecord & {
  kind: RegistrableKind; cpf_digest: string; birth_date: string; email: string | null; phone: string | null; created_at: string;
  closed_at: string | null; enrollment_code: string | null; course: string | null; class_group: string | null;
  job_title: string | null; department: string | null;
};

async function detailRow(viewer: SessionIdentity, schoolId: string, memberId: string, kindFilter: SQL): Promise<DetailRecord | undefined> {
  const [r] = await withUserTransaction(viewer, (tx) =>
    tx.execute<DetailRecord>(sql`
      select ${SELECT_ROW}, m.kind, m.cpf_digest, m.birth_date::text as birth_date, m.email::text as email, m.phone,
             m.created_at::text as created_at, m.closed_at::text as closed_at,
             sd.enrollment_code, sd.course, sd.class_group, ed.job_title, ed.department
      ${FROM_MEMBERS}
       where m.id = ${memberId} and m.school_id = ${schoolId} and ${kindFilter}`),
  );
  return r;
}

async function toDetail(schoolId: string, r: DetailRecord): Promise<MemberDetail> {
  return {
    ...toRow(r),
    kind: r.kind, birthDate: r.birth_date, email: r.email, phone: r.phone, createdAt: r.created_at, closedAt: r.closed_at,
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
