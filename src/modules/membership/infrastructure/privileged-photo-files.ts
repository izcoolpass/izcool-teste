import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { log } from "@/shared/infrastructure/logger";
import { storageBucket } from "@/shared/infrastructure/supabase/privileged-storage";
import type { PhotoFiles } from "../application/ports";
import { DRAFT_TTL_MINUTES } from "../domain/photo";

/** Private bucket created by migration 0020; WebP only, because the server re-encodes every upload. */
const BUCKET = "member-photos";
const PURGE_BATCH = 100;
const PURGE_MAX_BATCHES = 20;

const bucket = () => storageBucket(BUCKET);

async function removeFiles(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await bucket().remove([...paths]);
  if (error) throw new Error(`storage remove failed: ${error.message}`);
}

/**
 * One batch, locked with SKIP LOCKED so a member confirming a draft at that moment is never swept
 * from under them: a row locked by their submit is skipped, and one we locked first makes their
 * submit find nothing. The files go first, then the rows are recorded (drafts were never submitted,
 * so their rows go too, and only while still drafts). If Storage fails the transaction rolls back
 * and the next run retries. `actorAccountId` is set only when `where` reads `auth.uid()`.
 */
async function purgeBatch(where: SQL, actorAccountId: string | null = null): Promise<number> {
  return withSystemTransaction({ actorAccountId, purpose: "photo file purge (D89)" }, async (tx) => {
    const rows = await tx.execute<{ id: string; storage_path: string; status: string }>(sql`
      select id, storage_path, status::text as status from app.member_photos
       where file_deleted_at is null and (${where})
       order by created_at
       limit ${PURGE_BATCH}
       for update skip locked`);
    if (rows.length === 0) return 0;
    await removeFiles(rows.map((r) => r.storage_path));
    const ids = (status: "draft" | "kept") => JSON.stringify(rows.filter((r) => (r.status === "draft") === (status === "draft")).map((r) => r.id));
    await tx.execute(sql`delete from app.member_photos
      where status = 'draft' and id in (select jsonb_array_elements_text(${ids("draft")}::text::jsonb)::uuid)`);
    await tx.execute(sql`update app.member_photos set file_deleted_at = now()
      where id in (select jsonb_array_elements_text(${ids("kept")}::text::jsonb)::uuid)`);
    return rows.length;
  });
}

/** Retired files and drafts past their minutes, of one card or of all. */
const retired = (memberId: string | null) => sql`
  (not is_current or (status = 'draft' and created_at <= now() - make_interval(mins => ${DRAFT_TTL_MINUTES}::int)))
  and (${memberId}::uuid is null or member_id = ${memberId}::uuid)`;

export const photoFiles: PhotoFiles = {
  async put(path, webp) {
    const { error } = await bucket().upload(path, webp, { contentType: "image/webp", upsert: false, cacheControl: "600" });
    if (error) throw new Error(`storage upload failed: ${error.message}`);
  },

  remove: removeFiles,

  async read(path) {
    const { data, error } = await bucket().download(path);
    if (error || !data) {
      log.warn("photo file read failed", { reason: error?.message ?? "no data" });
      return null;
    }
    return new Uint8Array(await data.arrayBuffer());
  },

  /** D177 — "Cancelar": only the DRAFT rows of this card, whatever their age; pending and approved stay. */
  async discardDrafts(memberId) {
    await purgeBatch(sql`status = 'draft' and member_id = ${memberId}::uuid`);
  },

  /** D177 — logout: the drafts of every card this login opens (own, wards', minor dependents'), resolved in SQL for that account. */
  async discardHouseholdDrafts(accountId) {
    await purgeBatch(sql`status = 'draft' and member_id in (select app.my_household_member_ids())`, accountId);
  },

  async purgeRetired(memberId) {
    try {
      return await purgeBatch(retired(memberId ?? null));
    } catch (error) {
      log.warn("photo file purge failed; the daily job retries", { reason: error instanceof Error ? error.message : "unknown" });
      return 0;
    }
  },
};

export const discardHouseholdDrafts = photoFiles.discardHouseholdDrafts;

/** Daily job: every retired photo file and every draft past its 10 minutes, in batches. */
export async function purgePhotoFiles(): Promise<{ purged: number }> {
  let purged = 0;
  for (let i = 0; i < PURGE_MAX_BATCHES; i++) {
    const n = await purgeBatch(retired(null));
    purged += n;
    if (n < PURGE_BATCH) break;
  }
  return { purged };
}
