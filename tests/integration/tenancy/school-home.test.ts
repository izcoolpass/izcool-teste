import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MemberCard } from "@/modules/membership/application/ports";
import { insertDraftSql, reviewPhotoSql, submitDraftSql } from "@/modules/membership/infrastructure/photo-sql";
import { schoolHomeSql } from "@/modules/tenancy/infrastructure/school-home";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/** The school home's single read: first-step facts and 30-day numbers, each school seeing only itself. Every test rolls back. */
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
const home = (tx: Tx, accountId: string, schoolId: string) => asUser(tx, accountId, (sp) => schoolHomeSql(executorFor(sp), schoolId));

const EMPTY = { hasLogo: false, registered: 0, activeMembers: 0, activated: 0, activePartners: 0, approvedPhoto: false, uses30d: 0, savings30d: "0" };

async function world(tx: Tx) {
  const [adminA, officeA, adminB, ownerA, holder1, holder2] = users as [string, string, string, string, string, string];
  for (const u of [adminA, officeA, adminB, ownerA, holder1, holder2]) await createAccount(tx, u);
  const [schoolA, schoolB] = [await createSchool(tx), await createSchool(tx)];
  const storeA = await createPartner(tx);
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, officeA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
  await assignRole(tx, ownerA, "partner_owner", { partnerId: storeA });
  return { adminA, officeA, adminB, ownerA, holder1, holder2, schoolA, schoolB, storeA };
}

async function use(tx: Tx, school: string, partner: string, benefit: string, member: string, staff: string, saved: number, daysAgo: number, cancelledBy: string | null = null) {
  const [r] = await tx<{ id: string }[]>`
    insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount, cancelled_at, cancelled_by, cancel_reason)
    values (${school}, ${partner}, ${benefit}, ${member}, ${staff}, 'cpf', ${cancelledBy ? "cancelled" : "approved"}::app.redemption_status, true, ${saved},
            ${cancelledBy ? sql`now()` : null}, ${cancelledBy}, ${cancelledBy ? "Lançado por engano" : null}) returning id`;
  if (daysAgo > 0) await tx`update app.redemptions set created_at = now() - make_interval(days => ${daysAgo}) where id = ${r!.id}`;
}

describe("school home: first-step facts and numbers", () => {
  it("a new school has nothing done and zero numbers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await home(tx, w.adminA, w.schoolA)).toEqual(EMPTY);
    }));

  it("counts the school's own cards, activation, stores, approved photo and the last 30 days of use", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set logo_path = ${`${w.schoolA}/${randomUUID()}.webp`} where school_id = ${w.schoolA}`;
      const activated = await createMember(tx, w.schoolA, { accountId: w.holder1 });
      await createMember(tx, w.schoolA); // active, no access yet
      await createMember(tx, w.schoolA, { kind: "employee", status: "suspended" }); // registered, not active
      const deal = await createPartnership(tx, w.schoolA, w.storeA);
      await createPartnership(tx, w.schoolA, await createPartner(tx), "pending"); // invited, not accepted
      const benefit = await createBenefit(tx, deal, w.schoolA, w.storeA);
      const staff = await createStaff(tx, w.storeA);
      await use(tx, w.schoolA, w.storeA, benefit, activated.id, staff, 10, 0);
      await use(tx, w.schoolA, w.storeA, benefit, activated.id, staff, 2.5, 12);
      await use(tx, w.schoolA, w.storeA, benefit, activated.id, staff, 99, 31); // outside the window
      await use(tx, w.schoolA, w.storeA, benefit, activated.id, staff, 50, 1, staff); // not a use any more

      const before = { ...EMPTY, hasLogo: true, registered: 3, activeMembers: 2, activated: 1, activePartners: 1, uses30d: 2, savings30d: "12.50" };
      expect(await home(tx, w.adminA, w.schoolA)).toEqual(before);
      expect(await home(tx, w.officeA, w.schoolA)).toEqual(before);

      // A photo counts for the step only once approved.
      const card: MemberCard = { accountId: w.holder1, requestIp: null, memberId: activated.id, schoolId: w.schoolA };
      const photo = await asUser(tx, w.holder1, (sp) => insertDraftSql(executorFor(sp), card, `${card.memberId}/${randomUUID()}.webp`));
      expect(await asUser(tx, w.holder1, (sp) => submitDraftSql(executorFor(sp), card, photo))).toBe("ok");
      expect((await home(tx, w.adminA, w.schoolA)).approvedPhoto).toBe(false);
      expect(await asUser(tx, w.adminA, (sp) => reviewPhotoSql(executorFor(sp), w.schoolA, { photoId: photo, decision: "approve" }))).toEqual({ memberId: card.memberId });
      expect(await home(tx, w.adminA, w.schoolA)).toEqual({ ...before, approvedPhoto: true });
    }));

  it("another school, a store and a member read nothing about the school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set logo_path = ${`${w.schoolA}/${randomUUID()}.webp`} where school_id = ${w.schoolA}`;
      const member = await createMember(tx, w.schoolA, { accountId: w.holder1 });
      await createMember(tx, w.schoolB, { accountId: w.holder2 });
      const deal = await createPartnership(tx, w.schoolA, w.storeA);
      const benefit = await createBenefit(tx, deal, w.schoolA, w.storeA);
      await use(tx, w.schoolA, w.storeA, benefit, member.id, await createStaff(tx, w.storeA), 10, 0);

      // The other school's coordinator: its own school is untouched by A's data, and A's id counts nothing.
      expect(await home(tx, w.adminB, w.schoolB)).toEqual({ ...EMPTY, registered: 1, activeMembers: 1, activated: 1 });
      expect(await home(tx, w.adminB, w.schoolA)).toEqual(EMPTY);
      expect(await home(tx, w.adminA, w.schoolB)).toEqual(EMPTY);
      // A member of another school sees no card, store or use of this one.
      expect(await home(tx, w.holder2, w.schoolA)).toEqual(EMPTY);
      // The store sees its own parceria and uses (its RLS), never the school's cards or settings.
      expect(await home(tx, w.ownerA, w.schoolA)).toMatchObject({ hasLogo: false, registered: 0, activeMembers: 0, activated: 0, approvedPhoto: false });
    }));
});
