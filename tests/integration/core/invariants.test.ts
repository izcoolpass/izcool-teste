import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { CHECK_VIOLATION, FK_VIOLATION, PERMISSION_DENIED, RAISED, UNIQUE_VIOLATION, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool, createStaff, hex64 } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

async function redemption(tx: Tx, v: { school: string; partner: string; benefit: string; member: string; staff: string; status?: string }) {
  const [r] = await tx<{ id: string; created_at: string }[]>`
    insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount)
    values (${v.school}, ${v.partner}, ${v.benefit}, ${v.member}, ${v.staff}, 'cpf', ${v.status ?? "approved"}, true, 10)
    returning id, created_at::text as created_at`;
  return r!;
}

describe("members", () => {
  it("assigns a unique PREFIX-XXXXX code from the unambiguous alphabet", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx, { prefix: "KNN" });
      const a = await createMember(tx, school);
      const b = await createMember(tx, school);
      expect(a.member_code).toMatch(/^KNN-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
      expect(a.member_code).not.toBe(b.member_code);
    }));

  it("enforces the plan cap on active students + employees (dependents excluded)", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx, { limit: 2 });
      await createMember(tx, school);
      await createMember(tx, school, { kind: "employee" });
      await expectPgError(attempt(tx, (sp) => createMember(sp, school)), RAISED, /member limit reached/);
      const suspended = await createMember(tx, school, { status: "suspended" });
      await expectPgError(attempt(tx, (sp) => sp`update app.members set status = 'active' where id = ${suspended.id}`), RAISED, /member limit/);
    }));

  it("rejects the same CPF twice in one school but allows it in another (D49)", () =>
    withRollback(async (tx) => {
      const a = await createSchool(tx);
      const b = await createSchool(tx);
      const cpf = hex64();
      await createMember(tx, a, { cpfDigest: cpf });
      await expectPgError(attempt(tx, (sp) => createMember(sp, a, { cpfDigest: cpf })), UNIQUE_VIOLATION);
      await createMember(tx, b, { cpfDigest: cpf });
    }));

  it("tracks closed_at with the status (retention clock, D56)", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const m = await createMember(tx, school);
      const [closed] = await tx`update app.members set status = 'graduated' where id = ${m.id} returning closed_at`;
      expect(closed?.closed_at).toBeInstanceOf(Date);
      const [reopened] = await tx`update app.members set status = 'active' where id = ${m.id} returning closed_at`;
      expect(reopened?.closed_at).toBeNull();
    }));

  it("keeps kind-specific rules: employees have no expiry and cannot graduate", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const e = await createMember(tx, school, { kind: "employee" });
      await expectPgError(attempt(tx, (sp) => sp`update app.members set valid_until = '2030-01-01' where id = ${e.id}`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`update app.members set status = 'graduated' where id = ${e.id}`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.student_details (member_id, school_id) values (${e.id}, ${school})`), FK_VIOLATION);
    }));
});

describe("photos and change requests", () => {
  it("keeps one current photo per status and stamps the reviewer; review is one-way (D89)", () =>
    withRollback(async (tx) => {
      const [admin, student] = users as [string, string];
      await createAccount(tx, admin);
      await createAccount(tx, student);
      const school = await createSchool(tx);
      await assignRole(tx, admin, "school_staff", { schoolId: school });
      const m = await createMember(tx, school, { accountId: student });
      const path = () => `${m.id}/${crypto.randomUUID()}.webp`;
      const p1 = path();
      await asUser(tx, student, (s) => s`insert into app.member_photos (member_id, school_id, storage_path) values (${m.id}, ${school}, ${p1})`);
      await asUser(tx, student, (s) => s`insert into app.member_photos (member_id, school_id, storage_path) values (${m.id}, ${school}, ${path()})`);
      const current = await tx`select storage_path, status::text as status from app.member_photos where member_id = ${m.id} and is_current`;
      expect(current).toHaveLength(1);
      expect(current[0]).toMatchObject({ status: "draft" });
      expect(current[0]?.storage_path).not.toBe(p1);
      await asUser(tx, student, (s) => s`update app.member_photos set status = 'pending' where member_id = ${m.id} and is_current`);
      const [reviewed] = await asUser(tx, admin, (s) => s`update app.member_photos set status = 'approved' where member_id = ${m.id} and is_current returning reviewed_by`);
      expect(reviewed?.reviewed_by).toBe(admin);
      await expectPgError(attempt(tx, (s) => s`update app.member_photos set status = 'rejected', rejection_reason = 'bone_ou_chapeu' where member_id = ${m.id} and is_current`), RAISED, /already reviewed/);
      await expectPgError(
        asUser(tx, student, (s) => s`insert into app.member_photos (member_id, school_id, storage_path) values (${m.id}, ${school}, ${`${crypto.randomUUID()}/${crypto.randomUUID()}.webp`})`),
        CHECK_VIOLATION,
      );
    }));

  it("allows one pending change request per member and field (D88)", () =>
    withRollback(async (tx) => {
      const [student] = users as [string];
      await createAccount(tx, student);
      const school = await createSchool(tx);
      const m = await createMember(tx, school, { accountId: student });
      const ask = (field: "full_name" | "cpf") =>
        asUser(tx, student, (s) => s`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
          values (${school}, ${m.id}, ${student}, ${field}, 'v1:k1:aaaaaaaaaaaaaaaaaaaaaaaa')`);
      await ask("full_name");
      await ask("cpf");
      await expectPgError(ask("full_name"), UNIQUE_VIOLATION, /change_requests_one_pending_per_field/);
    }));
});

describe("partnerships and offers", () => {
  it("follows the transition rules per actor (V04 acceptance path)", () =>
    withRollback(async (tx) => {
      const [schoolAdmin, owner] = users as [string, string];
      await createAccount(tx, schoolAdmin);
      await createAccount(tx, owner);
      const school = await createSchool(tx);
      const partner = await createPartner(tx);
      await assignRole(tx, schoolAdmin, "school_admin", { schoolId: school });
      await assignRole(tx, owner, "partner_owner", { partnerId: partner });
      const [ps] = await asUser(tx, schoolAdmin, (s) =>
        s`insert into app.partnerships (school_id, partner_id, status, invited_by) values (${school}, ${partner}, 'pending', ${schoolAdmin}) returning id`);
      const id = ps!.id as string;
      await expectPgError(asUser(tx, schoolAdmin, (s) => s`update app.partnerships set status = 'active' where id = ${id}`), PERMISSION_DENIED, /not allowed/);
      const [accepted] = await asUser(tx, owner, (s) => s`update app.partnerships set status = 'active' where id = ${id} returning accepted_by, started_at`);
      expect(accepted).toMatchObject({ accepted_by: owner });
      await asUser(tx, owner, (s) => s`update app.partnerships set status = 'paused' where id = ${id}`);
      await expectPgError(asUser(tx, owner, (s) => s`update app.partnerships set status = 'active' where id = ${id}`), PERMISSION_DENIED);
      await asUser(tx, schoolAdmin, (s) => s`update app.partnerships set status = 'ended' where id = ${id}`);
      const [ended] = await tx`select ended_at from app.partnerships where id = ${id}`;
      expect(ended?.ended_at).toBeInstanceOf(Date);
    }));

  it("applies the school's approval mode and the monthly promotion cap", () =>
    withRollback(async (tx) => {
      const [owner] = users as [string];
      await createAccount(tx, owner);
      const school = await createSchool(tx);
      await tx`update app.school_settings set promo_approval_mode = 'manual', monthly_promo_cap = 1 where school_id = ${school}`;
      const partner = await createPartner(tx);
      await assignRole(tx, owner, "partner_owner", { partnerId: partner });
      const partnership = await createPartnership(tx, school, partner);
      const insert = (offerType: string) =>
        asUser(tx, owner, (s) => s`insert into app.benefits (partnership_id, school_id, partner_id, title, discount_type, discount_value, offer_type, starts_at, ends_at)
          values (${partnership}, ${school}, ${partner}, 'Promo relâmpago', 'percent', 30, ${offerType}, now(), now() + interval '2 days') returning approval_status`);
      const [first] = await insert("relampago");
      expect(first?.approval_status).toBe("pending");
      // Sessions cannot choose the approval status at all (column grant).
      await expectPgError(
        asUser(tx, owner, (s) => s`insert into app.benefits (partnership_id, school_id, partner_id, title, discount_type, discount_value, approval_status)
          values (${partnership}, ${school}, ${partner}, 'Forçado', 'percent', 10, 'approved')`),
        PERMISSION_DENIED,
      );
      await expectPgError(insert("relampago"), RAISED, /monthly promotion cap/);
      await insert("permanente");
    }));

  it("rejects an offer whose school/partner differ from its partnership (tenant-safe FK)", () =>
    withRollback(async (tx) => {
      const a = await createSchool(tx);
      const b = await createSchool(tx);
      const partner = await createPartner(tx);
      const partnership = await createPartnership(tx, a, partner);
      await expectPgError(attempt(tx, (sp) => createBenefit(sp, partnership, b, partner)), FK_VIOLATION);
    }));
});

describe("dependents", () => {
  it("creates the school's slots for a new student only", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const student = await createMember(tx, school);
      const employee = await createMember(tx, school, { kind: "employee" });
      const slots = await tx`select slot_index, slot_type from app.dependent_slots where holder_member_id = ${student.id} order by slot_index`;
      expect(slots.map((s) => s.slot_type)).toEqual(["free", "free", "paid", "paid"]);
      expect(await tx`select 1 from app.dependent_slots where holder_member_id = ${employee.id}`).toHaveLength(0);
    }));

  it("locks the slot for 6 months on approval and cascades the holder's suspension (D10, D18)", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const holder = await createMember(tx, school);
      const dep = await createMember(tx, school, { kind: "dependent" });
      const [slot] = await tx`select id from app.dependent_slots where holder_member_id = ${holder.id} and slot_index = 1`;
      await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${school}, ${slot!.id}, ${holder.id}, 'filho')`;
      await tx`update app.dependent_links set status = 'approved' where member_id = ${dep.id}`;
      const [locked] = await tx`select cpf_locked_until > now() + interval '179 days' as ok from app.dependent_slots where id = ${slot!.id}`;
      expect(locked?.ok).toBe(true);
      await tx`update app.members set status = 'suspended' where id = ${holder.id}`;
      const [d] = await tx`select status from app.members where id = ${dep.id}`;
      expect(d?.status).toBe("suspended");
    }));

  it("allows re-requesting a rejected person by reusing the row (DATA-ARCH §3.2 #3)", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const holder = await createMember(tx, school);
      const dep = await createMember(tx, school, { kind: "dependent" });
      const [slot] = await tx`select id from app.dependent_slots where holder_member_id = ${holder.id} and slot_index = 1`;
      await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${school}, ${slot!.id}, ${holder.id}, 'filho')`;
      await tx`update app.dependent_links set status = 'rejected', rejection_reason = 'Documento ilegível' where member_id = ${dep.id}`;
      await tx`update app.dependent_links set status = 'pending' where member_id = ${dep.id}`;
      const [row] = await tx`select status, rejection_reason, decided_at from app.dependent_links where member_id = ${dep.id}`;
      expect(row).toMatchObject({ status: "pending", rejection_reason: null, decided_at: null });
    }));
});

describe("redemptions", () => {
  async function counterWorld(tx: Tx) {
    const school = await createSchool(tx);
    const partner = await createPartner(tx);
    const partnership = await createPartnership(tx, school, partner);
    const benefit = await createBenefit(tx, partnership, school, partner);
    const staff = await createStaff(tx, partner);
    const member = await createMember(tx, school);
    return { school, partner, benefit, staff, member: member.id };
  }

  it("V34: erasing a member keeps the history with no owner", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const r = await redemption(tx, w);
      await tx`delete from app.members where id = ${w.member}`;
      const [row] = await tx`select member_id, school_id, saved_amount from app.redemptions where id = ${r.id}`;
      expect(row).toMatchObject({ member_id: null, school_id: w.school, saved_amount: "10.00" });
    }));

  it("history outlives nothing silently: tenants cannot be deleted while history exists", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      await redemption(tx, w);
      await expectPgError(attempt(tx, (sp) => sp`delete from app.partners where id = ${w.partner}`), FK_VIOLATION);
    }));

  it("ties status, deny reason and cancellation fields together", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      await expectPgError(attempt(tx, (sp) => redemption(sp, { ...w, status: "denied" })), CHECK_VIOLATION);
      const r = await redemption(tx, w);
      await expectPgError(attempt(tx, (sp) => sp`update app.redemptions set status = 'cancelled' where id = ${r.id}`), CHECK_VIOLATION);
      await tx`update app.redemptions set status = 'cancelled', cancelled_at = now(), cancelled_by = ${w.staff}, cancel_reason = 'Cliente desistiu' where id = ${r.id}`;
    }));

  it("rejects a redemption whose staff belongs to another partner", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const otherStaff = await createStaff(tx, await createPartner(tx));
      await expectPgError(attempt(tx, (sp) => redemption(sp, { ...w, staff: otherStaff })), FK_VIOLATION);
    }));

  it("allows one courtesy per member, ever", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const r1 = await redemption(tx, w);
      const r2 = await redemption(tx, w);
      // The partition key is resolved in SQL: postgres.js truncates timestamptz parameters to ms.
      const grant = (sp: Tx, redemptionId: string) =>
        sp`insert into app.courtesy_grants (member_id, redemption_id, redemption_created_at)
           select ${w.member}, id, created_at from app.redemptions where id = ${redemptionId}`;
      await grant(tx, r1.id);
      await expectPgError(attempt(tx, (sp) => grant(sp, r2.id)), UNIQUE_VIOLATION);
    }));
});

describe("audit log", () => {
  it("chains rows by hash and detects tampering", () =>
    withRollback(async (tx) => {
      const [admin] = users as [string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      const school = await createSchool(tx);
      await asUser(tx, admin, (s) => s`select app.write_audit('school.update', 'school', ${school}, ${school}, null, '{"name":"A"}', '{"name":"B"}', null)`);
      await asUser(tx, admin, (s) => s`select app.write_audit('school.update', 'school', ${school}, ${school}, null, '{"name":"B"}', '{"name":"C"}', 'ajuste')`);
      const [intact] = await tx`select app_private.verify_audit_chain() as broken`;
      expect(intact?.broken).toBeNull();
      const [last] = await tx`select seq, actor_account_id from app.audit_logs order by seq desc limit 1`;
      expect(last?.actor_account_id).toBe(admin);
      await tx`update app.audit_logs set justification = 'adulterado' where seq = ${last!.seq}`;
      const [broken] = await tx`select app_private.verify_audit_chain() as broken`;
      expect(Number(broken?.broken)).toBe(Number(last!.seq));
    }));
});
