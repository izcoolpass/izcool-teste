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

      const old = await draft(tx, w);
      await tx`update app.member_photos set created_at = now() - interval '5 days 1 minute' where id = ${old}`;
      await expectPgError(submit(tx, w, old), RAISED, /draft expired/);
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
  it("purges replaced drafts at once and drafts older than 5 days in the daily job; reads live photos", async () => {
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

      await sql`update app.member_photos set created_at = now() - interval '6 days' where id = ${live.id}`;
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
