import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { PERMISSION_DENIED, asUser, expectPgError, sql, withRollback, type Tx } from "../support/db";
import {
  assignRole, createAccount, createBenefit, createMember, createNetwork, createPartner, createPartnership, createSchool, createStaff, hex64,
} from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

/** Two schools in one network, one outsider school, one partner serving school A. */
async function world(tx: Tx) {
  const [adminA, staffA, adminB, studentA, ownerP, networkAdmin, superAdmin, otherStudentA] = users as [string, string, string, string, string, string, string, string];
  for (const u of [adminA, staffA, adminB, studentA, ownerP, networkAdmin, superAdmin, otherStudentA]) await createAccount(tx, u);
  const network = await createNetwork(tx);
  const schoolA = await createSchool(tx, { networkId: network });
  const schoolB = await createSchool(tx);
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
  await assignRole(tx, networkAdmin, "network_admin", { networkId: network });
  await assignRole(tx, superAdmin, "super_admin");
  const memberA = await createMember(tx, schoolA, { accountId: studentA });
  const memberA2 = await createMember(tx, schoolA, { accountId: otherStudentA });
  const memberB = await createMember(tx, schoolB);
  const partner = await createPartner(tx);
  await assignRole(tx, ownerP, "partner_owner", { partnerId: partner });
  const partnership = await createPartnership(tx, schoolA, partner);
  const benefit = await createBenefit(tx, partnership, schoolA, partner);
  const staff = await createStaff(tx, partner);
  return { adminA, staffA, adminB, studentA, ownerP, networkAdmin, superAdmin, schoolA, schoolB, memberA, memberA2, memberB, partner, partnership, benefit, staff };
}

const ids = (rows: readonly Record<string, unknown>[]) => rows.map((r) => String(r.id)).sort();

describe("tenant isolation (D32)", () => {
  it("a school admin sees only their school's members", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const seenA = await asUser(tx, w.adminA, (s) => s`select id from app.members`);
      expect(ids(seenA)).toEqual([w.memberA.id, w.memberA2.id].sort());
      const seenB = await asUser(tx, w.adminB, (s) => s`select id from app.members`);
      expect(ids(seenB)).toEqual([w.memberB.id]);
    }));

  it("a school admin cannot insert or update members of another school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date)
          values (${w.schoolB}, 'student', 'Intruso Silva', ${hex64()}, 'v1:k1:xxxxxxxxxxxxxxxxxxxx', '2004-01-01')`),
        PERMISSION_DENIED,
      );
      const updated = await asUser(tx, w.adminA, (s) => s`update app.members set full_name = 'Hackeado' where id = ${w.memberB.id} returning id`);
      expect(updated).toHaveLength(0);
    }));

  it("a student sees only their own card, not classmates", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const seen = await asUser(tx, w.studentA, (s) => s`select id from app.members`);
      expect(ids(seen)).toEqual([w.memberA.id]);
    }));

  it("a network admin reads the network's schools but not outsiders", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const schools = await asUser(tx, w.networkAdmin, (s) => s`select id from app.schools`);
      expect(ids(schools)).toEqual([w.schoolA]);
      await expectPgError(
        asUser(tx, w.networkAdmin, (s) => s`insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date)
          values (${w.schoolA}, 'student', 'Não Pode', ${hex64()}, 'v1:k1:xxxxxxxxxxxxxxxxxxxx', '2004-01-01')`),
        PERMISSION_DENIED,
      );
    }));

  it("a partner owner sees their partner and partnered schools' offers only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const partners = await asUser(tx, w.ownerP, (s) => s`select id from app.partners`);
      expect(ids(partners)).toEqual([w.partner]);
      const members = await asUser(tx, w.ownerP, (s) => s`select id from app.members`);
      expect(members).toHaveLength(0);
    }));

  it("members see the catalog of their school only while the partnership is active", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const before = await asUser(tx, w.studentA, (s) => s`select id from app.benefits`);
      expect(ids(before)).toEqual([w.benefit]);
      await tx`update app.partnerships set status = 'paused' where id = ${w.partnership}`;
      const after = await asUser(tx, w.studentA, (s) => s`select id from app.benefits`);
      expect(after).toHaveLength(0);
    }));
});

describe("security regressions", () => {
  it("V01: nobody in a session can re-point members.account_id", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`update app.members set account_id = ${w.superAdmin} where id = ${w.memberA.id}`),
        PERMISSION_DENIED,
      );
      await expectPgError(asUser(tx, w.superAdmin, (s) => s`update app.members set account_id = null where id = ${w.memberA.id}`), PERMISSION_DENIED);
    }));

  it("V10: kind and school_id of a member are immutable for sessions", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.adminA, (s) => s`update app.members set kind = 'employee' where id = ${w.memberA.id}`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.adminA, (s) => s`update app.members set school_id = ${w.schoolB} where id = ${w.memberA.id}`), PERMISSION_DENIED);
    }));

  it("V01/V10: a school admin cannot grant super_admin or roles in other schools", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role) values (${w.studentA}, 'super_admin')`), PERMISSION_DENIED);
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role, school_id) values (${w.studentA}, 'school_admin', ${w.schoolA})`),
        PERMISSION_DENIED,
      );
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role, school_id) values (${w.studentA}, 'school_staff', ${w.schoolB})`),
        PERMISSION_DENIED,
      );
      // D99: the grant must name its author — neither left blank nor attributed to someone else.
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role, school_id) values (${w.studentA}, 'school_staff', ${w.schoolA})`),
        PERMISSION_DENIED,
      );
      await expectPgError(
        asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role, school_id, granted_by) values (${w.studentA}, 'school_staff', ${w.schoolA}, ${w.studentA})`),
        PERMISSION_DENIED,
      );
      await asUser(tx, w.adminA, (s) => s`insert into app.role_assignments (account_id, role, school_id, granted_by) values (${w.studentA}, 'school_staff', ${w.schoolA}, ${w.adminA})`);
    }));

  it("V09: a suspended account loses every permission immediately", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.accounts set status = 'suspended' where id = ${w.adminA}`;
      const seen = await asUser(tx, w.adminA, (s) => s`select id from app.members`);
      expect(seen).toHaveLength(0);
      const updated = await asUser(tx, w.adminA, (s) => s`update app.members set full_name = 'Depois Suspenso' where id = ${w.memberA.id} returning id`);
      expect(updated).toHaveLength(0);
    }));

  it("V10: members cannot rewrite their notifications; only mark them read", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`insert into app.notifications (account_id, kind, title, body) values (${w.studentA}, 'school_notice', 'Aviso', 'Texto original')`;
      await expectPgError(asUser(tx, w.studentA, (s) => s`update app.notifications set body = 'phishing'`), PERMISSION_DENIED);
      const [marked] = await asUser(tx, w.studentA, (s) => s`select app.mark_notifications_read(null) as n`);
      expect(marked?.n).toBe(1);
    }));

  it("V11: the PIN digest is never readable by a session", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.ownerP, (s) => s`select pin_digest from app.partner_staff`), PERMISSION_DENIED);
      const names = await asUser(tx, w.ownerP, (s) => s`select id, display_name from app.partner_staff`);
      expect(ids(names)).toEqual([w.staff]);
    }));

  it("V12: a student cannot read the erasure tombstones", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`insert into app.member_erasures (school_id, cpf_digest, member_code, kind, reason) values (${w.schoolA}, ${hex64()}, 'X-22222', 'student', 'retention')`;
      const rows = await asUser(tx, w.studentA, (s) => s`select id from app.member_erasures`);
      expect(rows).toHaveLength(0);
    }));

  it("sessions cannot write redemptions, audit logs or activation codes directly", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.ownerP, (s) => s`delete from app.redemptions`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.superAdmin, (s) => s`delete from app.audit_logs`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.adminA, (s) => s`select * from app.activation_codes`), PERMISSION_DENIED);
    }));

  it("only school admins moderate offers, and only the approval status", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const byStaff = await asUser(tx, w.staffA, (s) => s`update app.benefits set approval_status = 'rejected' where id = ${w.benefit} returning id`);
      expect(byStaff).toHaveLength(0);
      await expectPgError(asUser(tx, w.adminA, (s) => s`update app.benefits set title = 'Reescrito' where id = ${w.benefit}`), PERMISSION_DENIED);
      const byAdmin = await asUser(tx, w.adminA, (s) => s`update app.benefits set approval_status = 'rejected', review_note = 'Fora do combinado' where id = ${w.benefit} returning approval_status`);
      expect(byAdmin[0]?.approval_status).toBe("rejected");
    }));

  it("write_audit refuses a school or partner outside the caller's reach", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.adminA, (s) => s`select app.write_audit('test.scope', 'school', ${w.schoolB}, ${w.schoolB}, null, null, null, null)`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.adminB, (s) => s`select app.write_audit('test.scope', 'partner', ${w.partner}, null, ${w.partner}, null, null, null)`), PERMISSION_DENIED);
      await asUser(tx, w.adminA, (s) => s`select app.write_audit('test.scope', 'partner', ${w.partner}, ${w.schoolA}, ${w.partner}, null, null, null)`);
      await asUser(tx, w.studentA, (s) => s`select app.write_audit('member.photo', 'member', ${w.memberA.id}, ${w.schoolA}, null, null, null, null)`);
    }));

  it("a holder stops seeing a dependent once the link is rejected", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const dep = await createMember(tx, w.schoolA, { kind: "dependent" });
      const [slot] = await tx`select id from app.dependent_slots where holder_member_id = ${w.memberA.id} and slot_index = 1`;
      await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${w.schoolA}, ${slot!.id}, ${w.memberA.id}, 'filho')`;
      const pending = await asUser(tx, w.studentA, (s) => s`select id from app.members`);
      expect(ids(pending)).toEqual([w.memberA.id, dep.id].sort());
      await tx`update app.dependent_links set status = 'rejected', rejection_reason = 'Documento ilegível' where member_id = ${dep.id}`;
      const after = await asUser(tx, w.studentA, (s) => s`select id from app.members`);
      expect(ids(after)).toEqual([w.memberA.id]);
    }));

  it("partner status only changes through set_partner_status (super admin, reason required)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.ownerP, (s) => s`update app.partners set status = 'active' where id = ${w.partner}`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.ownerP, (s) => s`select app.set_partner_status(${w.partner}, 'blocked', 'motivo qualquer')`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.superAdmin, (s) => s`select app.set_partner_status(${w.partner}, 'blocked', null)`), "P0001");
      await asUser(tx, w.superAdmin, (s) => s`select app.set_partner_status(${w.partner}, 'blocked', 'Reclamação confirmada')`);
      const [p] = await tx`select status from app.partners where id = ${w.partner}`;
      expect(p?.status).toBe("blocked");
      const [audit] = await tx`select action, justification from app.audit_logs where entity_id = ${w.partner}`;
      expect(audit).toMatchObject({ action: "partner.status", justification: "Reclamação confirmada" });
    }));
});
