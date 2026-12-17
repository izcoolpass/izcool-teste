import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { PERMISSION_DENIED, RAISED, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createNetwork, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/** D99 — database defense in depth (security audit 2026-10-19). Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

async function world(tx: Tx) {
  const [networkAdmin, staffA, ownerP, studentA] = users as [string, string, string, string];
  for (const u of [networkAdmin, staffA, ownerP, studentA]) await createAccount(tx, u);
  const network = await createNetwork(tx);
  const schoolA = await createSchool(tx, { networkId: network });
  await assignRole(tx, networkAdmin, "network_admin", { networkId: network });
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  const memberA = await createMember(tx, schoolA, { accountId: studentA });
  // The secretary also holds an employee card at the same school (D49).
  const staffCard = await createMember(tx, schoolA, { kind: "employee", accountId: staffA });
  const partner = await createPartner(tx);
  await assignRole(tx, ownerP, "partner_owner", { partnerId: partner });
  const partnership = await createPartnership(tx, schoolA, partner);
  const benefit = await createBenefit(tx, partnership, schoolA, partner);
  const staff = await createStaff(tx, partner);
  await tx`insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount)
           values (${schoolA}, ${partner}, ${benefit}, ${memberA.id}, ${staff}, 'cpf', 'approved', true, 12.5)`;
  return { networkAdmin, staffA, ownerP, schoolA, memberA, staffCard, partner, benefit };
}

describe("network admins get counts, never member rows (D99)", () => {
  it("member-level tables return nothing to a network admin", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      for (const table of ["members", "member_photos", "student_details", "employee_details", "change_requests", "dependent_links", "redemptions"]) {
        const rows = await asUser(tx, w.networkAdmin, (s) => s`select 1 from ${s(`app.${table}`)}`);
        expect(rows, table).toHaveLength(0);
      }
      // School staff still read their school's rows.
      expect(await asUser(tx, w.staffA, (s) => s`select id from app.members`)).toHaveLength(2);
    }));

  it("the count functions answer only for the caller's networks", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const counts = await asUser(tx, w.networkAdmin, (s) => s`select * from app.network_unit_counts(now() - interval '30 days', now())`);
      expect(counts).toEqual([expect.objectContaining({ school_id: w.schoolA, members: "2", activated: "2", students: "1", employees: "1", redemptions: "1" })]);
      const usage = await asUser(tx, w.networkAdmin, (s) => s`select * from app.network_partner_usage(now() - interval '30 days')`);
      expect(usage).toEqual([expect.objectContaining({ school_id: w.schoolA, partner_id: w.partner, benefit_id: w.benefit, redemptions: "1" })]);
      // Staff of the school are not its network: nothing.
      expect(await asUser(tx, w.staffA, (s) => s`select * from app.network_unit_counts(now() - interval '30 days', now())`)).toHaveLength(0);
      expect(await asUser(tx, w.staffA, (s) => s`select * from app.network_partner_usage(now() - interval '30 days')`)).toHaveLength(0);
    }));
});

describe("separation of duties (D99)", () => {
  it("staff cannot decide a correction of their own card", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [request] = await tx<{ id: string }[]>`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
        values (${w.schoolA}, ${w.staffCard.id}, ${w.staffA}, 'full_name', 'v1:k1:ciphertext-placeholder-value') returning id`;
      await expectPgError(
        attempt(tx, (sp) => asUser(sp, w.staffA, (s) => s`update app.change_requests set status = 'approved' where id = ${request!.id}`)),
        PERMISSION_DENIED,
        /own card/,
      );
    }));
});

describe("benefits (D70/D99)", () => {
  it("a store cannot turn a permanent benefit into a promotion", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(
        attempt(tx, (sp) => asUser(sp, w.ownerP, (s) => s`update app.benefits set offer_type = 'relampago' where id = ${w.benefit}`)),
        RAISED,
        /offer type cannot change/,
      );
      // Other edits still work.
      const edited = await asUser(tx, w.ownerP, (s) => s`update app.benefits set title = 'Almoço 25%' where id = ${w.benefit} returning id`);
      expect(edited).toHaveLength(1);
    }));
});

describe("partitions (D97/D99)", () => {
  it("every partition has RLS on and no session privilege, including new ones", () =>
    withRollback(async (tx) => {
      const year = new Date().getUTCFullYear();
      await tx`select app_private.ensure_yearly_partitions('redemptions', ${year + 5}, ${year + 5})`;
      const parts = await tx`select c.relname, c.relrowsecurity as rls,
          has_table_privilege('authenticated', c.oid, 'select') as auth_select,
          has_table_privilege('anon', c.oid, 'select') as anon_select
        from pg_inherits i join pg_class c on c.oid = i.inhrelid
       where i.inhparent in ('app.redemptions'::regclass, 'app.audit_logs'::regclass)`;
      expect(parts.length).toBeGreaterThan(4);
      expect(parts.map((p) => p.relname)).toContain(`redemptions_y${year + 5}`);
      for (const p of parts) expect({ name: p.relname, rls: p.rls, auth: p.auth_select, anon: p.anon_select }).toEqual({ name: p.relname, rls: true, auth: false, anon: false });
    }));
});
