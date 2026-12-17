import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { OwnPhotos, QueuedPhoto } from "../application/read-models";
import type { RegistrableKind } from "../domain/member";
import { DRAFT_TTL_MINUTES, photoUrl, type RejectionReason } from "../domain/photo";

/**
 * Read side of member photos, as the viewer's session (RLS) and filtered explicitly. Photos are
 * shown through `/api/fotos/<id>` (D90), which checks access again for every file it serves.
 */


type OwnRecord = {
  kind: "approved" | "pending" | "draft" | "rejected"; id: string; at: string;
  reason: RejectionReason | null; note: string | null;
};

export async function ownPhotos(viewer: SessionIdentity, memberId: string): Promise<OwnPhotos> {
  const { rows, cardActive } = await withUserTransaction(viewer, async (tx) => {
    const [[card], rows] = await Promise.all([
      tx.execute<{ active: boolean }>(sql`select status = 'active' as active from app.members where id = ${memberId}`),
      tx.execute<OwnRecord>(sql`
      with cur as (
        select id, status, created_at, submitted_at, reviewed_at
          from app.member_photos where member_id = ${memberId} and is_current
           and (status <> 'draft' or created_at > now() - make_interval(mins => ${DRAFT_TTL_MINUTES}::int))
      ),
      last_rejected as (
        select id, reviewed_at, rejection_reason, rejection_note
          from app.member_photos
         where member_id = ${memberId} and status = 'rejected'
           and not exists (select 1 from cur where status = 'pending')
           and reviewed_at > coalesce((select reviewed_at from cur where status = 'approved'), '-infinity')
         order by reviewed_at desc
         limit 1
      )
      select status::text as kind, id,
             (case status when 'approved' then reviewed_at when 'pending' then submitted_at
                          else created_at + make_interval(mins => ${DRAFT_TTL_MINUTES}::int) end)::text as at,
             null as reason, null as note
        from cur
      union all
      select 'rejected', id, reviewed_at::text, rejection_reason, rejection_note from last_rejected`),
    ]);
    return { rows, cardActive: card?.active === true };
  });
  const pick = (kind: OwnRecord["kind"]) => rows.find((r) => r.kind === kind);
  const url = (r: OwnRecord) => photoUrl(r.id);
  const [approved, pending, draft, rejected] = [pick("approved"), pick("pending"), pick("draft"), pick("rejected")];
  return {
    cardActive,
    approved: approved ? { url: url(approved), approvedAt: approved.at } : null,
    pending: pending ? { url: url(pending), submittedAt: pending.at } : null,
    draft: draft ? { id: draft.id, url: url(draft), expiresAt: draft.at } : null,
    rejected: rejected?.reason ? { reason: rejected.reason, note: rejected.note, at: rejected.at } : null,
  };
}

export const QUEUE_PAGE_SIZE = 24;


type QueueRecord = {
  id: string; full_name: string; member_code: string; kind: RegistrableKind; detail: string | null;
  submitted_at: string; current_id: string | null; total: number;
};

/** The school's queue, oldest first. */
export async function photoQueue(viewer: SessionIdentity, schoolId: string, page: number): Promise<{ rows: QueuedPhoto[]; total: number }> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<QueueRecord>(sql`
      select p.id, m.full_name, m.member_code, m.kind, p.submitted_at::text as submitted_at,
             case when m.kind = 'student' then sd.class_group else ed.job_title end as detail,
             cur.id as current_id, count(*) over ()::int as total
        from app.member_photos p
        join app.members m on m.id = p.member_id and m.school_id = p.school_id
        left join app.student_details sd on sd.member_id = m.id
        left join app.employee_details ed on ed.member_id = m.id
        left join app.member_photos cur on cur.member_id = p.member_id and cur.is_current and cur.status = 'approved'
       where p.school_id = ${schoolId} and p.status = 'pending' and p.is_current
       order by p.submitted_at, p.id
       limit ${QUEUE_PAGE_SIZE} offset ${(Math.max(1, page) - 1) * QUEUE_PAGE_SIZE}`),
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    rows: rows.map((r) => ({
      id: r.id, fullName: r.full_name, memberCode: r.member_code, kind: r.kind, detail: r.detail, submittedAt: r.submitted_at,
      url: photoUrl(r.id), currentUrl: r.current_id ? photoUrl(r.current_id) : null,
    })),
  };
}
