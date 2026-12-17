import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MemberCard } from "@/modules/membership/application/ports";
import { ownPhotoPendingSql, schoolQueuesSql } from "@/modules/membership/infrastructure/pending-work";
import { insertDraftSql, reviewPhotoSql, submitDraftSql } from "@/modules/membership/infrastructure/photo-sql";
import { benefitInput } from "@/modules/offers/domain/benefit";
import { createBenefitSql, reviewBenefitSql } from "@/modules/offers/infrastructure/benefit-sql";
import { offersAwaitingReviewSql, offersReturnedSql } from "@/modules/offers/infrastructure/pending-sql";
import { partnershipInvitesSql, storesAwaitingSql } from "@/modules/partners/infrastructure/pending-work";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/** The marks of waiting work in the navigation: each profile counts only its own school, store or card. Every test rolls back. */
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
const as = <T>(tx: Tx, accountId: string, work: (exec: SqlExecutor) => Promise<T>) => asUser(tx, accountId, (sp) => work(executorFor(sp)));

const offer = (partnershipId: string) => ({
  ...benefitInput.parse({
    partnershipId: "", title: "20% no cardápio", description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20", audience: "alunos,funcionarios,dependentes_alunos,dependentes_funcionarios",
    limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "0,1,2,3,4,5,6", validFromTime: "", validToTime: "", startsAt: "", endsAt: "", maxRedemptions: "",
  }),
  partnershipId,
});

async function world(tx: Tx) {
  const [adminA, officeA, adminB, ownerA, ownerB, root, holder1, holder2, holder3] = users as [string, string, string, string, string, string, string, string, string];
  for (const u of [adminA, officeA, adminB, ownerA, ownerB, root, holder1, holder2, holder3]) await createAccount(tx, u);
  const [schoolA, schoolB, schoolC] = [await createSchool(tx), await createSchool(tx), await createSchool(tx)];
  // Manual approval: a new offer waits for the school.
  await tx`update app.school_settings set promo_approval_mode = 'manual' where school_id in (${schoolA}, ${schoolB})`;
  const [storeA, storeB] = [await createPartner(tx), await createPartner(tx)];
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, officeA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
  await assignRole(tx, ownerA, "partner_owner", { partnerId: storeA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: storeB });
  await assignRole(tx, root, "super_admin");
  const card = async (school: string, accountId: string): Promise<MemberCard> => ({ accountId, requestIp: null, memberId: (await createMember(tx, school, { accountId })).id, schoolId: school });
  const [card1, card2, card3] = [await card(schoolA, holder1), await card(schoolA, holder2), await card(schoolB, holder3)];
  const dealA = await createPartnership(tx, schoolA, storeA);
  const dealB = await createPartnership(tx, schoolB, storeB);
  return { adminA, officeA, adminB, ownerA, ownerB, root, schoolA, schoolB, schoolC, storeA, storeB, card1, card2, card3, dealA, dealB };
}

const draft = (tx: Tx, card: MemberCard) => as(tx, card.accountId, (e) => insertDraftSql(e, card, `${card.memberId}/${randomUUID()}.webp`));
async function submitted(tx: Tx, card: MemberCard) {
  const id = await draft(tx, card);
  expect(await as(tx, card.accountId, (e) => submitDraftSql(e, card, id))).toBe("ok");
  return id;
}
const reject = (tx: Tx, staff: string, school: string, photoId: string) =>
  as(tx, staff, (e) => reviewPhotoSql(e, school, { photoId, decision: "reject", reason: "baixa_qualidade", note: null }));
async function newOffer(tx: Tx, owner: string, store: string, partnershipId: string) {
  const created = await as(tx, owner, (e) => createBenefitSql(e, store, offer(partnershipId)));
  if (created === "partnership_not_found") throw new Error("the parceria should be active");
  expect(created.approval).toBe("pending");
  return created.id;
}
const request = (tx: Tx, card: MemberCard, field: "full_name" | "cpf") =>
  tx`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
     values (${card.schoolId}, ${card.memberId}, ${card.accountId}, ${field}, 'v1:k1:ciphertext-placeholder-value')`;

describe("school marks: photos, corrections and offers", () => {
  it("staff count only their own school's queues", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submitted(tx, w.card1);
      await submitted(tx, w.card2);
      await submitted(tx, w.card3);
      await draft(tx, w.card3); // a draft is not in the queue yet
      await request(tx, w.card1, "full_name");

      expect(await as(tx, w.adminA, (e) => schoolQueuesSql(e, w.schoolA))).toEqual({ photos: 2, changeRequests: 1 });
      expect(await as(tx, w.officeA, (e) => schoolQueuesSql(e, w.schoolA))).toEqual({ photos: 2, changeRequests: 1 });
      expect(await as(tx, w.adminB, (e) => schoolQueuesSql(e, w.schoolB))).toEqual({ photos: 1, changeRequests: 0 });
      // RLS is the second lock: another school's id counts nothing, for staff, a store or a member.
      for (const outsider of [w.adminB, w.ownerA, w.card3.accountId]) {
        expect(await as(tx, outsider, (e) => schoolQueuesSql(e, w.schoolA))).toEqual({ photos: 0, changeRequests: 0 });
      }
      expect(await as(tx, w.adminA, (e) => schoolQueuesSql(e, w.schoolB))).toEqual({ photos: 0, changeRequests: 0 });
    }));

  it("a decided photo leaves the count", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const photo = await submitted(tx, w.card1);
      await submitted(tx, w.card2);
      await reject(tx, w.adminA, w.schoolA, photo);
      expect(await as(tx, w.adminA, (e) => schoolQueuesSql(e, w.schoolA))).toEqual({ photos: 1, changeRequests: 0 });
    }));

  it("offers waiting for approval are counted per school, and leave the count once decided or archived", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = await newOffer(tx, w.ownerA, w.storeA, w.dealA);
      const second = await newOffer(tx, w.ownerA, w.storeA, w.dealA);
      await newOffer(tx, w.ownerB, w.storeB, w.dealB);

      expect(await as(tx, w.adminA, (e) => offersAwaitingReviewSql(e, w.schoolA))).toBe(2);
      expect(await as(tx, w.adminB, (e) => offersAwaitingReviewSql(e, w.schoolB))).toBe(1);
      expect(await as(tx, w.adminA, (e) => offersAwaitingReviewSql(e, w.schoolB))).toBe(0);
      expect(await as(tx, w.adminB, (e) => offersAwaitingReviewSql(e, w.schoolA))).toBe(0);
      expect(await as(tx, w.ownerB, (e) => offersAwaitingReviewSql(e, w.schoolA))).toBe(0);

      expect(await as(tx, w.adminA, (e) => reviewBenefitSql(e, w.schoolA, first, "approved", null))).toBe("ok");
      await tx`update app.benefits set status = 'archived' where id = ${second}`;
      expect(await as(tx, w.adminA, (e) => offersAwaitingReviewSql(e, w.schoolA))).toBe(0);
    }));
});

describe("store marks: invites and refused offers", () => {
  it("an owner counts only the invites and refusals of the own store", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await createPartnership(tx, w.schoolB, w.storeA, "pending");
      await createPartnership(tx, w.schoolC, w.storeA, "pending");
      await createPartnership(tx, w.schoolA, w.storeB, "pending");
      const refused = await newOffer(tx, w.ownerB, w.storeB, w.dealB);
      await newOffer(tx, w.ownerA, w.storeA, w.dealA); // still waiting on the school, not on the store
      expect(await as(tx, w.adminB, (e) => reviewBenefitSql(e, w.schoolB, refused, "rejected", "Desconto abaixo do combinado."))).toBe("ok");

      expect(await as(tx, w.ownerA, (e) => partnershipInvitesSql(e, w.storeA))).toBe(2);
      expect(await as(tx, w.ownerB, (e) => partnershipInvitesSql(e, w.storeB))).toBe(1);
      expect(await as(tx, w.ownerA, (e) => partnershipInvitesSql(e, w.storeB))).toBe(0);
      expect(await as(tx, w.ownerB, (e) => partnershipInvitesSql(e, w.storeA))).toBe(0);

      expect(await as(tx, w.ownerB, (e) => offersReturnedSql(e, w.storeB))).toBe(1);
      expect(await as(tx, w.ownerA, (e) => offersReturnedSql(e, w.storeA))).toBe(0);
      expect(await as(tx, w.ownerA, (e) => offersReturnedSql(e, w.storeB))).toBe(0);
      expect(await as(tx, w.adminA, (e) => offersReturnedSql(e, w.storeB))).toBe(0);

      // Archiving the refused offer settles it.
      await tx`update app.benefits set status = 'archived' where id = ${refused}`;
      expect(await as(tx, w.ownerB, (e) => offersReturnedSql(e, w.storeB))).toBe(0);
    }));
});

describe("platform mark: stores waiting for the admin", () => {
  it("only the super admin sees stores that are not partnered with anyone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [before] = await tx<{ n: number }[]>`select count(*)::int as n from app.partners where status = 'pending'`;
      await createPartner(tx, "pending");
      expect(await as(tx, w.root, (e) => storesAwaitingSql(e))).toBe((before?.n ?? 0) + 1);
      for (const other of [w.adminA, w.ownerA, w.card1.accountId]) expect(await as(tx, other, (e) => storesAwaitingSql(e))).toBe(0);
    }));
});

describe("member mark: the own photo", () => {
  const own = (tx: Tx, card: MemberCard, viewer = card.accountId) => as(tx, viewer, (e) => ownPhotoPendingSql(e, card.memberId));

  it("a refused photo waits on its holder until a new one is sent; a draft waits for confirmation", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await own(tx, w.card1)).toBe(0); // no photo yet: the card page asks for it, not a mark
      const first = await submitted(tx, w.card1);
      expect(await own(tx, w.card1)).toBe(0); // waiting on the school
      await reject(tx, w.adminA, w.schoolA, first);
      expect(await own(tx, w.card1)).toBe(1);

      // Only the holder: a classmate, the other school's staff and a store count nothing for this card.
      for (const other of [w.card2.accountId, w.adminB, w.ownerA]) expect(await own(tx, w.card1, other)).toBe(0);
      expect(await own(tx, w.card2)).toBe(0);

      const again = await draft(tx, w.card1);
      expect(await own(tx, w.card1)).toBe(1); // still theirs to confirm
      expect(await as(tx, w.card1.accountId, (e) => submitDraftSql(e, w.card1, again))).toBe("ok");
      expect(await own(tx, w.card1)).toBe(0);
      expect(await as(tx, w.adminA, (e) => reviewPhotoSql(e, w.schoolA, { photoId: again, decision: "approve" }))).toEqual({ memberId: w.card1.memberId });
      expect(await own(tx, w.card1)).toBe(0); // the old refusal is behind the approval
    }));

  it("an unsent draft marks the tab only for 10 minutes (D177)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await draft(tx, w.card1);
      expect(await own(tx, w.card1)).toBe(1);
      await tx`update app.member_photos set created_at = now() - interval '11 minutes' where id = ${id}`;
      expect(await own(tx, w.card1)).toBe(0);
    }));

  it("a card that is not active is never marked", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await reject(tx, w.adminA, w.schoolA, await submitted(tx, w.card1));
      await tx`update app.members set status = 'suspended' where id = ${w.card1.memberId}`;
      expect(await own(tx, w.card1)).toBe(0);
    }));
});
