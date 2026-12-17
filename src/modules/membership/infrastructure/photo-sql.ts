import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { MemberCard, PhotoReviewOutcome, PhotoViewer, SubmitOutcome } from "../application/ports";
import { DRAFT_TTL_MINUTES, type PhotoReviewInput, type ViewablePhotoStatus } from "../domain/photo";

/**
 * Member photos (US4.2/US4.3, D89) inside the caller's transaction, as the caller's own session:
 * the member writes only for their own card (RLS), staff decide only pending photos of a managed
 * school (RLS), and the explicit `school_id`/`member_id` filters are the ownership check on top.
 * The triggers own the transitions: drafts replace drafts, a confirmed draft replaces the pending
 * photo, an approval retires the previous approved photo, and a decision is final.
 */

export async function insertDraftSql(tx: SqlExecutor, card: MemberCard, path: string): Promise<string> {
  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.member_photos (member_id, school_id, storage_path) values (${card.memberId}, ${card.schoolId}, ${path})
    returning id`);
  if (!row) throw new Error("photo draft insert returned no row");
  return row.id;
}

export async function submitDraftSql(tx: SqlExecutor, card: MemberCard, photoId: string): Promise<Extract<SubmitOutcome, "ok" | "not_found">> {
  const rows = await tx.execute(sql`
    update app.member_photos set status = 'pending'
     where id = ${photoId} and member_id = ${card.memberId} and school_id = ${card.schoolId} and status = 'draft' and is_current
       and created_at > now() - make_interval(mins => ${DRAFT_TTL_MINUTES}::int)
    returning id`);
  return rows.length > 0 ? "ok" : "not_found";
}

/** D90 — the file behind `/api/fotos/<id>`, if this viewer may see it (null otherwise, never why). */
export async function viewablePhotoSql(tx: SqlExecutor, viewer: PhotoViewer, photoId: string): Promise<{ path: string; status: ViewablePhotoStatus } | null> {
  const [row] = await tx.execute<{ storage_path: string; status: ViewablePhotoStatus }>(sql`
    select storage_path, status::text as status from app.member_photos
     where id = ${photoId} and file_deleted_at is null and status in ('approved', 'pending', 'draft')
       and (status <> 'draft' or created_at > now() - make_interval(mins => ${DRAFT_TTL_MINUTES}::int))
       and ((${viewer.memberId}::uuid is not null and member_id = ${viewer.memberId}::uuid)
         or (${viewer.schoolId}::uuid is not null and school_id = ${viewer.schoolId}::uuid and status <> 'draft'))`);
  return row ? { path: row.storage_path, status: row.status } : null;
}

type PhotoState = { member_id: string; status: string; is_current: boolean; own: boolean };

/** Why a photo of this school can (or cannot) be decided by the caller right now. */
async function classify(tx: SqlExecutor, schoolId: string, photoId: string): Promise<PhotoReviewOutcome> {
  const [row] = await tx.execute<PhotoState>(sql`
    select member_id, status::text as status, is_current, member_id in (select app.my_household_member_ids()) as own
      from app.member_photos where id = ${photoId} and school_id = ${schoolId}`);
  if (!row || row.status === "draft") return "not_found";
  if (row.status !== "pending") return "already_decided";
  if (!row.is_current) return "replaced";
  if (row.own) return "own_photo";
  return { memberId: row.member_id };
}

/** Classify → decide (the UPDATE locks and re-checks the row) → audit, without the note's text. */
export async function reviewPhotoSql(tx: SqlExecutor, schoolId: string, input: PhotoReviewInput): Promise<PhotoReviewOutcome> {
  const before = await classify(tx, schoolId, input.photoId);
  if (typeof before === "string") return before;
  const reject = input.decision === "reject" ? input : null;
  const rows = await tx.execute<{ member_id: string }>(sql`
    update app.member_photos
       set status = ${reject ? "rejected" : "approved"}::app.photo_status,
           rejection_reason = ${reject?.reason ?? null}, rejection_note = ${reject?.note ?? null}
     where id = ${input.photoId} and school_id = ${schoolId} and status = 'pending' and is_current
    returning member_id`);
  // Another reviewer or a newer photo got there between the check and the lock.
  if (rows.length === 0) {
    const now = await classify(tx, schoolId, input.photoId);
    return typeof now === "string" ? now : "not_found";
  }
  const after = { photo_id: input.photoId, status: reject ? "rejected" : "approved", reason: reject?.reason ?? null };
  await tx.execute(sql`select app.write_audit('member.photo_review', 'member', ${before.memberId}::uuid, ${schoolId}::uuid, null, null,
    ${JSON.stringify(after)}::text::jsonb, null)`);
  return before;
}
