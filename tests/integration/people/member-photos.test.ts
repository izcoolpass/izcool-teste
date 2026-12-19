import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MemberCard, PhotoViewer } from "@/modules/membership/application/ports";
import { cardState } from "@/modules/membership/domain/card";
import type { PhotoReviewInput } from "@/modules/membership/domain/photo";
import { memberCardSql, type CardRecord } from "@/modules/membership/infrastructure/card-queries";
import { insertDraftSql, reviewPhotoSql, submitDraftSql, viewablePhotoSql } from "@/modules/membership/infrastructure/photo-sql";
import { ownPhotos } from "@/modules/membership/infrastructure/photo-queries";
import { photoFiles, purgePhotoFiles } from "@/modules/membership/infrastructure/privileged-photo-files";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, RAISED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

const pathFor = (memberId: string) => `${memberId}/${randomUUID()}.webp`;

async function world(tx: Tx) {
  const [staffA, staffB, holder, other] = users as [string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, holder, other]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  const m = await createMember(tx, schoolA, { accountId: holder });
  const otherCard = await createMember(tx, schoolA, { accountId: other });
  const card: MemberCard = { accountId: holder, requestIp: null, memberId: m.id, schoolId: schoolA };
  return { staffA, staffB, holder, other, schoolA, schoolB, card, otherCard };
}

type World = Awaited<ReturnType<typeof world>>;

const draft = (tx: Tx, w: World, card = w.card) => asUser(tx, card.accountId, (sp) => insertDraftSql(executorFor(sp), card, pathFor(card.memberId)));
const submit = (tx: Tx, w: World, photoId: string, card = w.card) => asUser(tx, card.accountId, (sp) => submitDraftSql(executorFor(sp), card, photoId));
const review = (tx: Tx, staff: string, school: string, input: PhotoReviewInput) => asUser(tx, staff, (sp) => reviewPhotoSql(executorFor(sp), school, input));
const approve = (tx: Tx, w: World, photoId: string) => review(tx, w.staffA, w.schoolA, { photoId, decision: "approve" });
/** Current photos of a card, alphabetical by status (approved, draft, pending). */
const current = (tx: Tx, memberId: string) =>
  tx<{ id: string; status: string }[]>`select id, status::text as status from app.member_photos where member_id = ${memberId} and is_current order by status`;

/** Uploads, confirms and approves one photo; returns its id. */
async function approvedPhoto(tx: Tx, w: World) {
  const id = await draft(tx, w);
  expect(await submit(tx, w, id)).toBe("ok");
  expect(await approve(tx, w, id)).toEqual({ memberId: w.card.memberId });
  return id;
}

describe("photo drafts (US4.2, D89)", () => {
  it("an upload is a draft of the member's own active card; a new draft replaces it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = await draft(tx, w);
      const second = await draft(tx, w);
      expect(await current(tx, w.card.memberId)).toEqual([{ id: second, status: "draft" }]);
      const [retired] = await tx`select is_current from app.member_photos where id = ${first}`;
      expect(retired?.is_current).toBe(false);

      // Someone else's card, and a card that is not active.
      await expectPgError(asUser(tx, w.holder, (sp) => insertDraftSql(executorFor(sp), { ...w.card, memberId: w.otherCard.id }, pathFor(w.otherCard.id))), PERMISSION_DENIED);
      await tx`update app.members set status = 'suspended' where id = ${w.card.memberId}`;
      await expectPgError(draft(tx, w), RAISED, /card is not active/);
    }));

  it("only the member confirms, only a live draft; a confirmed draft replaces the pending photo", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const a = await draft(tx, w);
      expect(await asUser(tx, w.staffA, (sp) => submitDraftSql(executorFor(sp), w.card, a))).toBe("not_found");
      expect(await submit(tx, w, a)).toBe("ok");
      expect(await submit(tx, w, a)).toBe("not_found");

      const b = await draft(tx, w);
      expect(await current(tx, w.card.memberId)).toEqual([{ id: b, status: "draft" }, { id: a, status: "pending" }]);
      expect(await submit(tx, w, b)).toBe("ok");
      expect(await current(tx, w.card.memberId)).toEqual([{ id: b, status: "pending" }]);
      // The replaced pending photo can no longer be decided.
      expect(await approve(tx, w, a)).toBe("replaced");

      // D177: a draft is live for 10 minutes. The use case's own SQL refuses it first (not_found, like a missing one).
      const stale = await draft(tx, w);
      await tx`update app.member_photos set created_at = now() - interval '11 minutes' where id = ${stale}`;
      expect(await submit(tx, w, stale)).toBe("not_found");
      expect(await current(tx, w.card.memberId)).toContainEqual({ id: stale, status: "draft" });
      const fresh = await draft(tx, w);
      await tx`update app.member_photos set created_at = now() - interval '9 minutes' where id = ${fresh}`;
      expect(await submit(tx, w, fresh)).toBe("ok");

      // The trigger keeps its 5 days as a backstop for any other writer of the row.
      const old = await draft(tx, w);
      await tx`update app.member_photos set created_at = now() - interval '5 days 1 minute' where id = ${old}`;
      await expectPgError(asUser(tx, w.holder, (sp) => sp`update app.member_photos set status = 'pending' where id = ${old}`), RAISED, /draft expired/);
    }));
});

describe("photo moderation (US4.3, D89)", () => {
  it("the approved photo stays in force until a new one is approved, and stays when the new one is rejected", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = await approvedPhoto(tx, w);
      const [stamped] = await tx`select reviewed_by, reviewed_at is not null as dated from app.member_photos where id = ${first}`;
      expect(stamped).toEqual({ reviewed_by: w.staffA, dated: true });

      const rejectedOne = await draft(tx, w);
      await submit(tx, w, rejectedOne);
      expect(await current(tx, w.card.memberId)).toEqual([{ id: first, status: "approved" }, { id: rejectedOne, status: "pending" }]);
      expect(await review(tx, w.staffA, w.schoolA, { photoId: rejectedOne, decision: "reject", reason: "oculos_escuros", note: "Sem óculos" })).toEqual({ memberId: w.card.memberId });
      expect(await current(tx, w.card.memberId)).toEqual([{ id: first, status: "approved" }]);

      const second = await draft(tx, w);
      await submit(tx, w, second);
      await approve(tx, w, second);
      expect(await current(tx, w.card.memberId)).toEqual([{ id: second, status: "approved" }]);

      const audits = await tx`select after from app.audit_logs where action = 'member.photo_review' and entity_id = ${w.card.memberId} order by seq`;
      expect(audits.map((a) => (a.after as { status: string }).status)).toEqual(["approved", "rejected", "approved"]);
      expect(JSON.stringify(audits)).not.toContain("Sem óculos");
    }));

  it("staff decide only pending photos of their school, never their own; a decision is final", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await draft(tx, w);
      expect(await approve(tx, w, id)).toBe("not_found");
      // RLS: staff never even see a draft as updatable.
      expect(await asUser(tx, w.staffA, (sp) => sp`update app.member_photos set status = 'approved' where id = ${id} returning id`)).toEqual([]);
      await submit(tx, w, id);

      expect(await review(tx, w.staffB, w.schoolB, { photoId: id, decision: "approve" })).toBe("not_found");
      expect(await review(tx, w.staffB, w.schoolA, { photoId: id, decision: "approve" })).toBe("not_found");
      // A member cannot approve their own photo by hand either.
      expect(await asUser(tx, w.holder, (sp) => sp`update app.member_photos set status = 'approved' where id = ${id} returning id`)).toEqual([]);

      expect(await review(tx, w.staffA, w.schoolA, { photoId: id, decision: "reject", reason: "bone_ou_chapeu", note: null })).toEqual({ memberId: w.card.memberId });
      expect(await approve(tx, w, id)).toBe("already_decided");
      // Decided rows leave the staff's update policy; even the owner connection cannot reword them.
      expect(await asUser(tx, w.staffA, (sp) => sp`update app.member_photos set rejection_note = 'outra' where id = ${id} returning id`)).toEqual([]);
      await expectPgError(attempt(tx, (sp) => sp`update app.member_photos set rejection_note = 'outra' where id = ${id}`), RAISED, /already reviewed/);

      // Staff who also hold a card of the school never decide their own photo.
      const ownCard = await createMember(tx, w.schoolA, { kind: "employee", accountId: w.staffA });
      const self: MemberCard = { accountId: w.staffA, requestIp: null, memberId: ownCard.id, schoolId: w.schoolA };
      const mine = await draft(tx, w, self);
      await submit(tx, w, mine, self);
      expect(await approve(tx, w, mine)).toBe("own_photo");
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.member_photos set status = 'approved' where id = ${mine}`), PERMISSION_DENIED, /own photo/);
    }));
});

describe("photo files: who may load /api/fotos/<id> (D90)", () => {
  const viewer = (accountId: string, scope: { memberId?: string; schoolId?: string }): PhotoViewer =>
    ({ accountId, requestIp: null, memberId: scope.memberId ?? null, schoolId: scope.schoolId ?? null });
  const seen = (tx: Tx, v: PhotoViewer, photoId: string) => asUser(tx, v.accountId, (sp) => viewablePhotoSql(executorFor(sp), v, photoId));

  it("the holder sees their own drafts and photos; staff see submitted photos of their school only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const holder = viewer(w.holder, { memberId: w.card.memberId });
      const staffA = viewer(w.staffA, { schoolId: w.schoolA });

      const id = await draft(tx, w);
      expect(await seen(tx, holder, id)).toMatchObject({ status: "draft" });
      expect(await seen(tx, staffA, id)).toBeNull();
      await submit(tx, w, id);
      expect(await seen(tx, staffA, id)).toMatchObject({ status: "pending" });
      await approve(tx, w, id);
      expect(await seen(tx, holder, id)).toMatchObject({ status: "approved" });
      expect(await seen(tx, staffA, id)).toMatchObject({ status: "approved" });
    }));

  it("an expired draft (10 minutes) is no longer served, not even to its holder (D177)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const holder = viewer(w.holder, { memberId: w.card.memberId });
      const id = await draft(tx, w);
      await tx`update app.member_photos set created_at = now() - interval '9 minutes' where id = ${id}`;
      expect(await seen(tx, holder, id)).toMatchObject({ status: "draft" });
      await tx`update app.member_photos set created_at = now() - interval '11 minutes' where id = ${id}`;
      expect(await seen(tx, holder, id)).toBeNull();
    }));

  it("another member and another school get nothing, even when they claim the right scope", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await approvedPhoto(tx, w);
      // Their own scope: filtered out explicitly.
      expect(await seen(tx, viewer(w.other, { memberId: w.otherCard.id }), id)).toBeNull();
      expect(await seen(tx, viewer(w.staffB, { schoolId: w.schoolB }), id)).toBeNull();
      // A forged scope: RLS still hides the row.
      expect(await seen(tx, viewer(w.other, { memberId: w.card.memberId }), id)).toBeNull();
      expect(await seen(tx, viewer(w.staffB, { schoolId: w.schoolA }), id)).toBeNull();
      // No scope at all.
      expect(await seen(tx, viewer(w.holder, {}), id)).toBeNull();
    }));

  it("never serves a rejected photo or one whose file is gone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const holder = viewer(w.holder, { memberId: w.card.memberId });
      const rejected = await draft(tx, w);
      await submit(tx, w, rejected);
      await review(tx, w.staffA, w.schoolA, { photoId: rejected, decision: "reject", reason: "baixa_qualidade", note: null });
      expect(await seen(tx, holder, rejected)).toBeNull();

      const retired = await approvedPhoto(tx, w);
      await approvedPhoto(tx, w);
      expect(await seen(tx, holder, retired)).toMatchObject({ status: "approved" });
      await tx`update app.member_photos set file_deleted_at = now() where id = ${retired}`;
      expect(await seen(tx, holder, retired)).toBeNull();
    }));
});

describe("the member's card (US4.1, D89)", () => {
  const stateOf = (r: CardRecord | null) =>
    r && cardState({ status: r.status, expired: r.expired, photo: { approved: r.photo_id !== null, pending: r.photo_pending, rejected: r.photo_rejected } });

  it("follows the photo, keeps the approved one while a new one waits, and only its holder reads it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const card = () => asUser(tx, w.holder, (sp) => memberCardSql(executorFor(sp), w.card.memberId));
      expect(stateOf(await card())).toBe("photo_missing");

      const first = await draft(tx, w);
      await submit(tx, w, first);
      expect(stateOf(await card())).toBe("photo_pending");
      await approve(tx, w, first);
      const approved = await card();
      expect(stateOf(approved)).toBe("active");
      expect(approved?.photo_approved_at).not.toBeNull();

      const next = await draft(tx, w);
      await submit(tx, w, next);
      expect(stateOf(await card())).toBe("active");

      expect(await asUser(tx, w.other, (sp) => memberCardSql(executorFor(sp), w.card.memberId))).toBeNull();
    }));

  it("expires by the school's own calendar day; a non-active card says so", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      // Valid until "today" in Pago Pago (UTC-11): still valid there, and always past in Kiritimati
      // (UTC+14, 25 h ahead), whatever the hour the test runs.
      await tx`update app.members set valid_until = (now() at time zone 'Pacific/Pago_Pago')::date where id = ${w.card.memberId}`;
      const expiredIn = async (zone: string) => {
        await tx`update app.schools set time_zone = ${zone} where id = ${w.schoolA}`;
        return (await asUser(tx, w.holder, (sp) => memberCardSql(executorFor(sp), w.card.memberId)))?.expired;
      };
      expect(await expiredIn("Pacific/Pago_Pago")).toBe(false);
      expect(await expiredIn("Pacific/Kiritimati")).toBe(true);
      await tx`update app.members set status = 'suspended' where id = ${w.card.memberId}`;
      expect(stateOf(await asUser(tx, w.holder, (sp) => memberCardSql(executorFor(sp), w.card.memberId)))).toBe("suspended");
    }));
});

describe("photo files in Storage (D89)", () => {
  it("purges replaced drafts at once and drafts older than 10 minutes in the sweep; reads live photos", async () => {
    const [holder] = users as [string];
    // Committed on purpose: the purge runs on its own connection. Removed in `finally`.
    const { school, memberId } = await sql.begin(async (tx) => {
      await createAccount(tx, holder);
      const school = await createSchool(tx);
      return { school, memberId: (await createMember(tx, school, { accountId: holder })).id };
    });
    const paths: string[] = [];
    try {
      const webp = new Uint8Array(await sharp({ create: { width: 8, height: 10, channels: 3, background: "#123" } }).webp().toBuffer());
      const addDraft = async () => {
        const path = pathFor(memberId);
        paths.push(path);
        await photoFiles.put(path, webp);
        const [row] = await sql<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${memberId}, ${school}, ${path}) returning id`;
        return { id: row!.id, path };
      };
      const replaced = await addDraft();
      const live = await addDraft();
      expect(await photoFiles.read(replaced.path)).not.toBeNull();
      expect(await photoFiles.read(live.path)).not.toBeNull();

      expect(await photoFiles.purgeRetired(memberId)).toBe(1);
      expect(await sql`select id from app.member_photos where id = ${replaced.id}`).toEqual([]);
      expect(await photoFiles.read(replaced.path)).toBeNull();
      expect(await photoFiles.read(live.path)).toEqual(webp);

      await sql`update app.member_photos set created_at = now() - interval '11 minutes' where id = ${live.id}`;
      expect((await purgePhotoFiles()).purged).toBeGreaterThanOrEqual(1);
      expect(await sql`select id from app.member_photos where member_id = ${memberId}`).toEqual([]);
      expect(await photoFiles.read(live.path)).toBeNull();
    } finally {
      await photoFiles.remove(paths).catch(() => undefined);
      await sql`delete from app.member_photos where member_id = ${memberId}`;
      await sql`delete from app.members where school_id = ${school}`;
      await sql`delete from app.school_settings where school_id = ${school}`;
      await sql`delete from app.schools where id = ${school}`;
      await sql`delete from app.accounts where id = ${holder}`;
    }
  });
});

describe("discarding drafts (D177)", () => {
  it("cancel deletes only the card's drafts; the household discard covers own, dependent and ward cards and nobody else's", async () => {
    const [holder, stranger, staff] = users as [string, string, string];
    // Committed on purpose: the discard runs on its own privileged connection. Removed in `finally`.
    const w = await sql.begin(async (tx) => {
      for (const id of [holder, stranger, staff]) await createAccount(tx, id);
      const school = await createSchool(tx);
      await assignRole(tx, staff, "school_staff", { schoolId: school });
      const own = await createMember(tx, school, { kind: "employee", accountId: holder });
      const dependent = await createMember(tx, school, { kind: "dependent" });
      const ward = await createMember(tx, school);
      await tx`update app.members set birth_date = current_date - interval '10 years' where id = ${ward.id}`; // a guardian opens the card of a minor only (D134)
      const alien = await createMember(tx, school, { accountId: stranger });
      const [slot] = await tx<{ id: string }[]>`insert into app.dependent_slots (holder_member_id, school_id, holder_kind, slot_index, slot_type)
        values (${own.id}, ${school}, 'employee', 1, 'free') returning id`;
      await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dependent.id}, ${school}, ${slot!.id}, ${own.id}, 'filho')`;
      await tx`update app.dependent_links set status = 'approved', decided_at = now() where member_id = ${dependent.id}`;
      await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
        values (${school}, ${ward.id}, ${holder}, 'Responsável', 'other', 'active', now())`;
      return { school, own: own.id, dependent: dependent.id, ward: ward.id, alien: alien.id };
    });
    const insertPhoto = async (memberId: string) => {
      const [row] = await sql<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${memberId}, ${w.school}, ${pathFor(memberId)}) returning id`;
      return row!.id;
    };
    /** Runs the transition the way the member's or the staff's session does: the trigger reads the claim. */
    const as = (account: string, work: (tx: Tx) => Promise<unknown>) =>
      sql.begin(async (tx) => {
        await tx`select set_config('request.jwt.claim.sub', ${account}, true)`;
        await work(tx);
      });
    const left = async (memberId: string) =>
      (await sql<{ status: string }[]>`select status::text as status from app.member_photos where member_id = ${memberId} order by status`).map((r) => r.status);
    try {
      // Own card: an approved photo, then a pending one, then a draft. Cancel removes only the draft.
      const approved = await insertPhoto(w.own);
      await as(holder, (tx) => tx`update app.member_photos set status = 'pending' where id = ${approved}`);
      await as(staff, (tx) => tx`update app.member_photos set status = 'approved' where id = ${approved}`);
      const pending = await insertPhoto(w.own);
      await as(holder, (tx) => tx`update app.member_photos set status = 'pending' where id = ${pending}`);
      await insertPhoto(w.own);
      expect(await left(w.own)).toEqual(["approved", "draft", "pending"]);
      const alienDraft = await insertPhoto(w.alien);

      await photoFiles.discardDrafts(w.own);
      expect(await left(w.own)).toEqual(["approved", "pending"]);
      await photoFiles.discardDrafts(w.own); // nothing to cancel: still fine
      expect(await left(w.own)).toEqual(["approved", "pending"]);
      expect(await left(w.alien)).toEqual(["draft"]);

      // The live listing hides an expired draft and says when a fresh one ends.
      const stale = await insertPhoto(w.own);
      await sql`update app.member_photos set created_at = now() - interval '11 minutes' where id = ${stale}`;
      expect((await ownPhotos({ accountId: holder }, w.own)).draft).toBeNull();
      await sql`update app.member_photos set created_at = now() - interval '1 minute' where id = ${stale}`;
      const shown = (await ownPhotos({ accountId: holder }, w.own)).draft;
      expect(shown?.id).toBe(stale);
      expect(Date.parse(shown!.expiresAt) - Date.now()).toBeGreaterThan(8 * 60_000);
      expect(Date.parse(shown!.expiresAt) - Date.now()).toBeLessThan(10 * 60_000);

      // Logout: every card this login opens, and nobody else's.
      await insertPhoto(w.dependent);
      await insertPhoto(w.ward);
      await photoFiles.discardHouseholdDrafts(holder);
      expect(await left(w.own)).toEqual(["approved", "pending"]);
      expect(await left(w.dependent)).toEqual([]);
      expect(await left(w.ward)).toEqual([]);
      expect(await sql`select id from app.member_photos where id = ${alienDraft}`).toHaveLength(1);
    } finally {
      await sql`delete from app.member_photos where school_id = ${w.school}`;
      await sql`delete from app.guardianships where school_id = ${w.school}`;
      await sql`delete from app.dependent_links where school_id = ${w.school}`;
      await sql`delete from app.dependent_slots where school_id = ${w.school}`;
      await sql`delete from app.members where school_id = ${w.school}`;
      await sql`delete from app.role_assignments where school_id = ${w.school}`;
      await sql`delete from app.school_settings where school_id = ${w.school}`;
      await sql`delete from app.schools where id = ${w.school}`;
      for (const id of [holder, stranger, staff]) await sql`delete from app.accounts where id = ${id}`.catch(() => undefined);
    }
  });
});
