import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schoolPainelSql, storePainelSql } from "@/modules/statistics/infrastructure/painel-summary-queries";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/** The Painel reads as the viewer's session: each store and school sees its own numbers only. Every test rolls back. */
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
const storeRead = (tx: Tx, accountId: string, partnerId: string) => asUser(tx, accountId, (sp) => storePainelSql(executorFor(sp), partnerId));
const schoolRead = (tx: Tx, accountId: string, schoolId: string) => asUser(tx, accountId, (sp) => schoolPainelSql(executorFor(sp), schoolId));

/** `when`: "now", or "last_month" (the 10th day before this month's 1st, in São Paulo). */
async function redeem(tx: Tx, school: string, partner: string, benefit: string, member: string, staff: string, saved: number, when: "now" | "last_month", status = "approved") {
  const [r] = await tx<{ id: string }[]>`
    insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount, cancelled_at, cancelled_by, cancel_reason)
    values (${school}, ${partner}, ${benefit}, ${member}, ${staff}, 'cpf', ${status}::app.redemption_status, true, ${saved},
            ${status === "cancelled" ? sql`now()` : null}, ${status === "cancelled" ? staff : null}, ${status === "cancelled" ? "Lançado por engano" : null}) returning id`;
  if (when === "last_month")
    await tx`update app.redemptions set created_at = ((date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '10 days') at time zone 'America/Sao_Paulo') where id = ${r!.id}`;
}

async function world(tx: Tx) {
  const [adminA, adminB, ownerA, ownerB, holder] = users as [string, string, string, string, string];
  for (const u of [adminA, adminB, ownerA, ownerB, holder]) await createAccount(tx, u);
  const [schoolA, schoolB] = [await createSchool(tx, { limit: 50 }), await createSchool(tx)];
  const [storeA, storeB] = [await createPartner(tx), await createPartner(tx)];
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
  await assignRole(tx, ownerA, "partner_owner", { partnerId: storeA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: storeB });

  const memberA = await createMember(tx, schoolA, { accountId: holder });
  await createMember(tx, schoolA); // active, not activated
  await createMember(tx, schoolA, { kind: "employee" });
  await createMember(tx, schoolA, { kind: "dependent" });
  await createMember(tx, schoolA, { status: "suspended" }); // not active
  const memberB = await createMember(tx, schoolB);

  const dealA = await createPartnership(tx, schoolA, storeA);
  await createPartnership(tx, schoolB, storeA, "pending"); // an invitation the store has not answered
  const dealB = await createPartnership(tx, schoolB, storeB);
  const benefitA = await createBenefit(tx, dealA, schoolA, storeA);
  const benefitB = await createBenefit(tx, dealB, schoolB, storeB);
  const staffA = await createStaff(tx, storeA);
  const staffB = await createStaff(tx, storeB);

  await redeem(tx, schoolA, storeA, benefitA, memberA.id, staffA, 10, "now");
  await redeem(tx, schoolA, storeA, benefitA, memberA.id, staffA, 2.5, "now");
  await redeem(tx, schoolA, storeA, benefitA, memberA.id, staffA, 50, "now", "cancelled"); // not a use any more
  await redeem(tx, schoolA, storeA, benefitA, memberA.id, staffA, 7, "last_month");
  await redeem(tx, schoolB, storeB, benefitB, memberB.id, staffB, 99, "now");
  return { adminA, adminB, ownerA, ownerB, schoolA, schoolB, storeA, storeB };
}

describe("Painel summary reads", () => {
  it("the store owner reads its own month, offers, parcerias, attendants and last uses", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const facts = await storeRead(tx, w.ownerA, w.storeA);
      expect(facts).toMatchObject({
        usesThisMonth: 2, usesLastMonth: 1, savedThisMonthCents: 1250,
        activeOffers: 1, offersAwaitingApproval: 0, activePartnerships: 1, pendingInvites: 1, activeAttendants: 1,
      });
      expect(facts.lastUses).toHaveLength(3);
      expect(facts.lastUses[0]).toMatchObject({ timeZone: "America/Sao_Paulo", benefitTitle: "Almoço 20%" });
      expect(Object.keys(facts.lastUses[0]!).sort()).toEqual(["at", "benefitTitle", "id", "schoolName", "timeZone"]);
    }));

  it("a store never reads another store's numbers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const other = await storeRead(tx, w.ownerB, w.storeA);
      expect(other).toMatchObject({ usesThisMonth: 0, usesLastMonth: 0, savedThisMonthCents: 0, activeOffers: 0, activePartnerships: 0, pendingInvites: 0, activeAttendants: 0 });
      expect(other.lastUses).toEqual([]);
      expect(await storeRead(tx, w.ownerB, w.storeB)).toMatchObject({ usesThisMonth: 1, activePartnerships: 1, pendingInvites: 0 });
      // A school coordinator reads nothing of the store's panel either.
      expect((await storeRead(tx, w.adminB, w.storeA)).usesThisMonth).toBe(0);
    }));

  it("the school reads its active cards by kind, activation, stores and this month's uses", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await schoolRead(tx, w.adminA, w.schoolA)).toEqual({
        memberLimit: 50, students: 2, employees: 1, dependents: 1, activeCards: 4, activatedCards: 1,
        activePartners: 1, usesThisMonth: 2, savedThisMonthCents: 1250,
      });
    }));

  it("a school never reads another school's numbers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await schoolRead(tx, w.adminB, w.schoolA)).toBeNull();
      expect(await schoolRead(tx, w.adminA, w.schoolB)).toBeNull();
      expect(await schoolRead(tx, w.adminB, w.schoolB)).toMatchObject({ students: 1, activeCards: 1, activePartners: 1, usesThisMonth: 1, savedThisMonthCents: 9900 });
    }));
});
