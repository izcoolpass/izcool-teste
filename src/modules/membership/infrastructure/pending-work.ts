import "server-only";
import { sql } from "drizzle-orm";
import { cache } from "react";
import type { Actor } from "@/modules/identity";
import { inboxScopeOf, unreadCountSql } from "@/modules/notifications";
import { offersAwaitingReviewSql } from "@/modules/offers";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { DRAFT_TTL_MINUTES } from "../domain/photo";
import { memberSelf, membershipActor } from "./wiring";

/**
 * What waits on the active profile, for the marks in the navigation. One transaction as the caller's
 * own session (RLS), scoped by the school or card of the ACTIVE profile, never by input.
 */

export interface SchoolPendingWork {
  /** Photos in the moderation queue. */
  photos: number;
  /** Corrections of name or CPF, plus "sou responsável por…" requests (D136), waiting for a decision. */
  changeRequests: number;
  /** Store offers waiting for approval; always 0 for the office, which cannot moderate them. */
  offersToReview: number;
  /** D144/D160: dependent requests and slot release requests waiting for a decision. */
  dependentRequests: number;
}

export interface MemberPendingWork {
  /** 1 when the member has to act on the photo: a refused one to replace, or a draft to confirm. */
  ownPhoto: number;
  /** D145: unread notices of the ACCOUNT (any profile), counted in the same transaction as the photo mark. */
  unreadNotifications: number;
}

/** The two queues of the school's office, in one statement. */
export async function schoolQueuesSql(tx: SqlExecutor, schoolId: string): Promise<Pick<SchoolPendingWork, "photos" | "changeRequests">> {
  const [row] = await tx.execute<{ photos: number; change_requests: number }>(sql`
    select (select count(*)::int from app.member_photos p where p.school_id = ${schoolId} and p.status = 'pending' and p.is_current) as photos,
           ((select count(*)::int from app.change_requests r where r.school_id = ${schoolId} and r.status = 'pending')
            -- D136: "Sou responsável por…" requests wait in the same queue (Solicitações).
            + (select count(*)::int from app.guardian_requests g where g.school_id = ${schoolId} and g.status = 'pending')) as change_requests`);
  return { photos: Number(row?.photos ?? 0), changeRequests: Number(row?.change_requests ?? 0) };
}

/**
 * Whether an ACTIVE card waits on its holder for the photo. Same rule as the photo screen
 * (`ownPhotos`): the last refusal counts until a new photo is sent or a later one is approved.
 */
export async function ownPhotoPendingSql(tx: SqlExecutor, memberId: string): Promise<number> {
  const [row] = await tx.execute<{ n: number }>(sql`
    select count(*)::int as n
      from app.members m
     where m.id = ${memberId} and m.status = 'active'
       and (exists (select 1 from app.member_photos d where d.member_id = m.id and d.is_current and d.status = 'draft'
                       and d.created_at > now() - make_interval(mins => ${DRAFT_TTL_MINUTES}::int))
            or (not exists (select 1 from app.member_photos w where w.member_id = m.id and w.is_current and w.status = 'pending')
                and exists (select 1 from app.member_photos r
                             where r.member_id = m.id and r.status = 'rejected'
                               and r.reviewed_at > coalesce((select a.reviewed_at from app.member_photos a
                                                              where a.member_id = m.id and a.is_current and a.status = 'approved'), '-infinity'))))`);
  return Number(row?.n ?? 0);
}

/** Cached per request by primitives: the navigation marks and the school home share one read. */
const loadSchoolPendingWork = cache(async (accountId: string, schoolId: string, moderatesOffers: boolean): Promise<SchoolPendingWork> =>
  withUserTransaction({ accountId }, async (tx) => {
    const exec = executorOf(tx);
    const [queues, offersToReview, [dependents]] = await Promise.all([
      schoolQueuesSql(exec, schoolId),
      moderatesOffers ? offersAwaitingReviewSql(exec, schoolId) : 0,
      exec.execute<{ n: number }>(sql`select ((select count(*) from app.dependent_links where school_id = ${schoolId}::uuid and status = 'pending') + (select count(*) from app.dependent_slot_requests where school_id = ${schoolId}::uuid and status = 'pending'))::int as n`),
    ]);
    return { ...queues, offersToReview, dependentRequests: Number(dependents?.n ?? 0) };
  }),
);

export async function schoolPendingWork(actor: Actor): Promise<SchoolPendingWork> {
  const { schoolId } = membershipActor(actor);
  if (!schoolId) return { photos: 0, changeRequests: 0, offersToReview: 0, dependentRequests: 0 };
  return loadSchoolPendingWork(actor.accountId, schoolId, actor.profile.kind === "role" && actor.profile.role === "school_admin");
}

export async function memberPendingWork(actor: Actor): Promise<MemberPendingWork> {
  const { memberId } = memberSelf(actor);
  return withUserTransaction({ accountId: actor.accountId }, async (tx) => {
    const exec = executorOf(tx);
    const [ownPhoto, unreadNotifications] = await Promise.all([memberId ? ownPhotoPendingSql(exec, memberId) : 0, unreadCountSql(exec, actor.accountId, inboxScopeOf(actor))]);
    return { ownPhoto, unreadNotifications };
  });
}
