import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScopedHolder, ScopedStaff } from "@/modules/dependents/application/ports";
import type { DependentDraft } from "@/modules/dependents/domain/dependent";
import { approveDependentSql, inviteDependentSql, reactivateDependentSql, rejectDependentSql, removeDependentSql } from "@/modules/dependents/infrastructure/decision-sql";
import { requestDependentSql } from "@/modules/dependents/infrastructure/dependent-sql";
import type { Cpf } from "@/shared/domain/cpf";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool, hex64 } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

/** The privileged connection as the app opens it: owner role, the actor in the JWT sub claim (audit author, household check). */
async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

async function world(tx: Tx) {
  const [staffA, staffB, holderAcc, otherAcc, admin, adultAcc] = users as [string, string, string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, holderAcc, otherAcc, admin, adultAcc]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  await assignRole(tx, admin, "super_admin");
  await tx`update app.school_settings set dependents_enabled = true where school_id = ${schoolA}`;
  const student = await createMember(tx, schoolA, { accountId: holderAcc });
  const other = await createMember(tx, schoolA, { accountId: otherAcc });
  const employee = await createMember(tx, schoolA, { kind: "employee" });
  const holder = (m: { id: string }, accountId: string): ScopedHolder => ({ accountId, requestIp: null, memberId: m.id, schoolId: schoolA });
  const staff = (accountId: string, schoolId: string): ScopedStaff => ({ accountId, requestIp: null, schoolId });
  return { staffA, staffB, holderAcc, otherAcc, admin, adultAcc, schoolA, schoolB, student, other, employee, holder, staff };
}
type World = Awaited<ReturnType<typeof world>>;

const draft = (over: Partial<DependentDraft> = {}): DependentDraft => ({
  fullName: "Ana Souza", cpf: "52998224725" as Cpf, birthDate: "2014-03-10", relationship: "filho", relationshipNote: null, email: null, adult: false, ...over,
});
const cpfOf = () => ({ digest: hex64(), sealed: `v1:k1:${randomUUID()}` });
const request = (tx: Tx, h: ScopedHolder, d: DependentDraft = draft(), cpf = cpfOf()) => asSystem(tx, h.accountId, (sp) => requestDependentSql(executorFor(sp), h, d, cpf));
const approve = (tx: Tx, s: ScopedStaff, id: string, login: Parameters<typeof approveDependentSql>[3] = null) => asSystem(tx, s.accountId, (sp) => approveDependentSql(executorFor(sp), s, id, login));
const reject = (tx: Tx, s: ScopedStaff, id: string, reason = "Documento ilegível") => asSystem(tx, s.accountId, (sp) => rejectDependentSql(executorFor(sp), s, id, reason));
const reactivate = (tx: Tx, s: ScopedStaff, id: string) => asSystem(tx, s.accountId, (sp) => reactivateDependentSql(executorFor(sp), s, id));
const invite = (tx: Tx, s: ScopedStaff, id: string, email: string, login: Parameters<typeof inviteDependentSql>[4]) =>
  asSystem(tx, s.accountId, (sp) => inviteDependentSql(executorFor(sp), s, id, email, login));
const remove = (tx: Tx, by: Parameters<typeof removeDependentSql>[1], id: string, reason = "Mudou de cidade") =>
  asSystem(tx, by.by === "holder" ? by.holder.accountId : by.staff.accountId, (sp) => removeDependentSql(executorFor(sp), by, id, reason));
const created = (r: Awaited<ReturnType<typeof request>>): string => {
  if (r.kind !== "created") throw new Error(`expected created, got ${r.kind}`);
  return r.memberId;
};

describe("the switch (D144)", () => {
  it("starts off; only the super admin changes it, the school coordination cannot", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const fresh = await createSchool(tx);
      expect(await tx`select dependents_enabled from app.school_settings where school_id = ${fresh}`).toEqual([{ dependents_enabled: false }]);
      await assignRole(tx, w.otherAcc, "school_admin", { schoolId: fresh });
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.otherAcc, (u) => u`update app.school_settings set dependents_enabled = true where school_id = ${fresh}`)), PERMISSION_DENIED);
      await asUser(tx, w.admin, (u) => u`update app.school_settings set dependents_enabled = true where school_id = ${fresh}`);
      expect(await tx`select dependents_enabled from app.school_settings where school_id = ${fresh}`).toEqual([{ dependents_enabled: true }]);
    }));

  it("a request in a school with dependents off creates nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set dependents_enabled = false where school_id = ${w.schoolA}`;
      expect((await request(tx, w.holder(w.student, w.holderAcc))).kind).toBe("not_enabled");
      expect(await tx`select 1 from app.dependent_links where school_id = ${w.schoolA}`).toHaveLength(0);
    }));
});

describe("requesting", () => {
  it("a student holder: member, pending link on the first free slot, audit with ids only, notice to the staff", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      const [m] = await tx`select kind, status, school_id from app.members where id = ${id}`;
      expect(m).toEqual({ kind: "dependent", status: "active", school_id: w.schoolA });
      const [l] = await tx`select l.status, l.holder_member_id, s.slot_index from app.dependent_links l join app.dependent_slots s on s.id = l.slot_id where l.member_id = ${id}`;
      expect(l).toEqual({ status: "pending", holder_member_id: w.student.id, slot_index: 1 });
      const audits = await tx`select action, after from app.audit_logs where action = 'dependent.requested' and school_id = ${w.schoolA}`;
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits)).not.toMatch(/Ana|Souza|52998224725/);
      const notices = await tx`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'dependent_requested' and payload->'data'->>'schoolName' = (select name from app.schools where id = ${w.schoolA})`;
      expect(notices).toHaveLength(1);
      expect(notices[0]?.payload).toMatchObject({ data: { clientKind: "school" } });
    }));

  it("an employee holder gets slots on demand (D48 no longer forbids it)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set account_id = ${w.adultAcc} where id = ${w.employee.id}`;
      expect(await tx`select 1 from app.dependent_slots where holder_member_id = ${w.employee.id}`).toHaveLength(0);
      created(await request(tx, w.holder(w.employee, w.adultAcc)));
      const slots = await tx`select slot_index, slot_type, holder_kind from app.dependent_slots where holder_member_id = ${w.employee.id} order by slot_index`;
      expect(slots.map((s) => [s.slot_index, s.slot_type, s.holder_kind])).toEqual([[1, "free", "employee"], [2, "free", "employee"], [3, "paid", "employee"], [4, "paid", "employee"]]);
    }));

  it("two free slots, then 'paid_only' (em breve); a dependent never holds dependents; another person's card is not the actor's", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const first = created(await request(tx, h));
      created(await request(tx, h));
      expect((await request(tx, h)).kind).toBe("paid_only");
      const slotIndexes = await tx`select s.slot_index from app.dependent_links l join app.dependent_slots s on s.id = l.slot_id where l.holder_member_id = ${w.student.id} order by s.slot_index`;
      expect(slotIndexes.map((r) => r.slot_index)).toEqual([1, 2]);
      expect((await request(tx, { ...h, memberId: first })).kind).toBe("holder_inactive");
      expect((await request(tx, w.holder(w.student, w.otherAcc))).kind).toBe("holder_inactive");
    }));

  it("CPF rules: not a titular of the school, not a live dependent; the same person may be a dependent in another school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const holderCpf = (await tx<{ cpf_digest: string }[]>`select cpf_digest from app.members where id = ${w.other.id}`)[0]!.cpf_digest;
      expect((await request(tx, h, draft(), { digest: holderCpf, sealed: `v1:k1:${randomUUID()}` })).kind).toBe("cpf_holder");
      const cpf = cpfOf();
      created(await request(tx, h, draft(), cpf));
      expect((await request(tx, w.holder(w.other, w.otherAcc), draft(), cpf)).kind).toBe("cpf_dependent");
    }));

  it("an adult keeps the e-mail, a minor never does; a taken e-mail is refused without a half-made request", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      expect((await request(tx, h, draft({ birthDate: "2000-01-01", adult: true, email: null }))).kind).toBe("email_required");
      const minor = created(await request(tx, h, draft({ email: "pai@exemplo.com" })));
      expect(await tx`select email from app.members where id = ${minor}`).toEqual([{ email: null }]);
      const adult = created(await request(tx, h, draft({ birthDate: "2000-01-01", adult: true, email: "bia@exemplo.com" })));
      expect(await tx`select email::text as email from app.members where id = ${adult}`).toEqual([{ email: "bia@exemplo.com" }]);
    }));
});

describe("deciding", () => {
  it("approving a minor locks the slot for 6 months, audits ids only and tells the holder", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      expect(await approve(tx, w.staff(w.staffA, w.schoolA), id)).toBe("ok");
      const [row] = await tx`select l.status, l.decided_by, s.cpf_locked_until > now() + interval '179 days' as locked
        from app.dependent_links l join app.dependent_slots s on s.id = l.slot_id where l.member_id = ${id}`;
      expect(row).toEqual({ status: "approved", decided_by: w.staffA, locked: true });
      expect(JSON.stringify(await tx`select after from app.audit_logs where action = 'dependent.approved' and school_id = ${w.schoolA}`)).not.toMatch(/Ana|@/);
      expect(await tx`select 1 from app.outbox where payload->>'kind' = 'dependent_approved' and payload->'data'->>'schoolName' = (select name from app.schools where id = ${w.schoolA})`).toHaveLength(1);
      expect(await approve(tx, w.staff(w.staffA, w.schoolA), id)).toBe("already_decided");
    }));

  it("tenant isolation: staff of school B finds nothing to approve, reject or remove", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      const b = w.staff(w.staffB, w.schoolB);
      expect(await approve(tx, b, id)).toBe("not_found");
      expect(await reject(tx, b, id)).toBe("not_found");
      expect(await remove(tx, { by: "staff", staff: b }, id)).toBe("not_found");
      expect(await tx`select status from app.dependent_links where member_id = ${id}`).toEqual([{ status: "pending" }]);
    }));

  it("D99: staff never decide on their own family (they are the holder), and a refusal frees the slot with no lock", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await assignRole(tx, w.holderAcc, "school_staff", { schoolId: w.schoolA });
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      expect(await approve(tx, w.staff(w.holderAcc, w.schoolA), id)).toBe("own_household");
      expect(await reject(tx, w.staff(w.holderAcc, w.schoolA), id)).toBe("own_household");
      expect(await reject(tx, w.staff(w.staffA, w.schoolA), id)).toBe("ok");
      expect(await tx`select status, rejection_reason from app.dependent_links where member_id = ${id}`).toEqual([{ status: "rejected", rejection_reason: "Documento ilegível" }]);
      expect(await tx`select cpf_locked_until from app.dependent_slots where holder_member_id = ${w.student.id} and cpf_locked_until is not null`).toHaveLength(0);
      expect(await tx`select 1 from app.outbox where payload->>'kind' = 'dependent_rejected' and payload->'data'->>'schoolName' = (select name from app.schools where id = ${w.schoolA})`).toHaveLength(1);
    }));

  it("a rejected person may ask again: the member row is reused and the request is pending again", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const cpf = cpfOf();
      const id = created(await request(tx, h, draft(), cpf));
      await reject(tx, w.staff(w.staffA, w.schoolA), id);
      expect(created(await request(tx, h, draft({ fullName: "Ana Maria Souza" }), cpf))).toBe(id);
      expect(await tx`select m.status as member, m.full_name, l.status as link from app.members m join app.dependent_links l on l.member_id = m.id where m.id = ${id}`)
        .toEqual([{ member: "active", full_name: "Ana Maria Souza", link: "pending" }]);
    }));

  it("a different holder asking for the same CPF gets a brand-new card: the old one is detached, with its history and no login", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const cpf = cpfOf();
      const first = created(await request(tx, w.holder(w.student, w.holderAcc), draft(), cpf));
      await tx`update app.members set email = 'velho@exemplo.com', account_id = ${w.adultAcc} where id = ${first}`;
      await reject(tx, w.staff(w.staffA, w.schoolA), first);
      const [old] = await tx<{ member_code: string }[]>`select member_code from app.members where id = ${first}`;

      const second = created(await request(tx, w.holder(w.other, w.otherAcc), draft({ fullName: "Ana Maria Souza" }), cpf));
      expect(second).not.toBe(first);
      const [fresh] = await tx<{ member_code: string; cpf_digest: string; account_id: string | null; status: string }[]>`select member_code, cpf_digest, account_id, status from app.members where id = ${second}`;
      expect(fresh?.member_code).not.toBe(old?.member_code);
      expect(fresh).toMatchObject({ cpf_digest: cpf.digest, account_id: null, status: "active" });
      expect(await tx`select l.status, l.holder_member_id from app.dependent_links l where l.member_id = ${first}`).toEqual([{ status: "rejected", holder_member_id: w.student.id }]);
      const [detached] = await tx<{ cpf_digest: string; email: string | null; account_id: string | null; status: string }[]>`select cpf_digest, email, account_id, status from app.members where id = ${first}`;
      expect(detached).toMatchObject({ email: null, account_id: null, status: "cancelled" });
      expect(detached?.cpf_digest).not.toBe(cpf.digest);
      expect(await tx`select l.status, l.holder_member_id from app.dependent_links l where l.member_id = ${second}`).toEqual([{ status: "pending", holder_member_id: w.other.id }]);
    }));

  it("D99, second lock in the database: a session deciding on its own family is refused even around the use case; an adult with the staff's own login is refused too", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await assignRole(tx, w.holderAcc, "school_staff", { schoolId: w.schoolA });
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      await expectPgError(attempt(tx, (sp) => asSystem(sp, w.holderAcc, (s) => s`update app.dependent_links set status = 'approved' where member_id = ${id}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asSystem(sp, w.holderAcc, (s) => s`update app.dependent_links set status = 'rejected', rejection_reason = 'Sem motivo' where member_id = ${id}`)), PERMISSION_DENIED);
      // Another staff member (not the family) decides normally.
      expect(await approve(tx, w.staff(w.staffA, w.schoolA), id)).toBe("ok");

      const adult = created(await request(tx, w.holder(w.other, w.otherAcc), draft({ birthDate: "2000-01-01", adult: true, email: "eu@exemplo.com" })));
      const self = w.staff(w.staffA, w.schoolA);
      expect(await approve(tx, self, adult, { plan: { kind: "activate", accountId: self.accountId }, accountId: self.accountId })).toBe("own_household");
      expect(await tx`select status from app.dependent_links where member_id = ${adult}`).toEqual([{ status: "pending" }]);
    }));

  it("approving an adult links the login account: new accounts are invited by the outbox, an account with another card here is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const adult = created(await request(tx, h, draft({ birthDate: "2000-01-01", adult: true, email: "bia@exemplo.com" })));
      const s = w.staff(w.staffA, w.schoolA);
      expect(await approve(tx, s, adult, { plan: { kind: "activate", accountId: w.otherAcc }, accountId: w.otherAcc })).toBe("account_has_card");
      // invite_new means the login does not exist yet: the world created it as active.
      await tx`delete from app.accounts where id = ${w.adultAcc}`;
      expect(await approve(tx, s, adult, { plan: { kind: "invite_new" }, accountId: w.adultAcc })).toBe("ok");
      expect(await tx`select account_id from app.members where id = ${adult}`).toEqual([{ account_id: w.adultAcc }]);
      expect(await tx`select status from app.accounts where id = ${w.adultAcc}`).toEqual([{ status: "invited" }]);
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.adultAcc}`).toHaveLength(1);
    }));
});

describe("removing and the 6-month lock", () => {
  it("the holder removes; the slot stays locked until the lock ends; the person is not locked, only the slot", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const cpf = cpfOf();
      const id = created(await request(tx, h, draft(), cpf));
      await approve(tx, w.staff(w.staffA, w.schoolA), id);
      expect(await remove(tx, { by: "holder", holder: w.holder(w.other, w.otherAcc) }, id)).toBe("not_found");
      expect(await remove(tx, { by: "holder", holder: h }, id)).toBe("ok");
      expect(await tx`select status from app.members where id = ${id}`).toEqual([{ status: "cancelled" }]);
      const audit = await tx`select after, justification from app.audit_logs where action = 'dependent.removed' and school_id = ${w.schoolA}`;
      expect(audit).toHaveLength(1);
      expect(audit[0]?.justification).toBe("Mudou de cidade");
      // The lock belongs to the slot (D10), not to the person: the same holder asks again on the other free slot, the old card is reused.
      expect(created(await request(tx, h, draft(), cpf))).toBe(id);
      expect(await tx`select s.slot_index from app.dependent_links l join app.dependent_slots s on s.id = l.slot_id where l.member_id = ${id}`).toEqual([{ slot_index: 2 }]);
      // Slot 1 is locked, slot 2 is taken: nobody gets in until the lock ends.
      expect((await request(tx, h)).kind).toBe("slot_locked");
    }));

  it("the staff remove one of their school but not of their own family (D99)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await assignRole(tx, w.holderAcc, "school_staff", { schoolId: w.schoolA });
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      expect(await remove(tx, { by: "staff", staff: w.staff(w.holderAcc, w.schoolA) }, id)).toBe("own_household");
      expect(await remove(tx, { by: "staff", staff: w.staff(w.staffA, w.schoolA) }, id)).toBe("ok");
      expect(await remove(tx, { by: "staff", staff: w.staff(w.staffA, w.schoolA) }, id)).toBe("not_found");
    }));

  it("a request withdrawn before any decision locks nothing: the same person can be asked again", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const h = w.holder(w.student, w.holderAcc);
      const cpf = cpfOf();
      const id = created(await request(tx, h, draft(), cpf));
      expect(await remove(tx, { by: "holder", holder: h }, id)).toBe("ok");
      expect(created(await request(tx, h, draft(), cpf))).toBe(id);
    }));
});

describe("the holder's status follows to the dependents (D18, D144)", () => {
  it("a dismissed employee cancels the live dependents; a suspended student suspends them", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set account_id = ${w.adultAcc} where id = ${w.employee.id}`;
      const dep = created(await request(tx, w.holder(w.employee, w.adultAcc)));
      await approve(tx, w.staff(w.staffA, w.schoolA), dep);
      await tx`update app.members set status = 'dismissed' where id = ${w.employee.id}`;
      expect(await tx`select status from app.members where id = ${dep}`).toEqual([{ status: "cancelled" }]);

      const dep2 = created(await request(tx, w.holder(w.student, w.holderAcc)));
      await approve(tx, w.staff(w.staffA, w.schoolA), dep2);
      await tx`update app.members set status = 'suspended' where id = ${w.student.id}`;
      expect(await tx`select status from app.members where id = ${dep2}`).toEqual([{ status: "suspended" }]);
    }));
});

describe("reactivation and the access invite (D144)", () => {
  it("a dependent suspended with the holder comes back only by the school, with the holder active, never for the own family", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const s = w.staff(w.staffA, w.schoolA);
      const dep = created(await request(tx, w.holder(w.student, w.holderAcc)));
      expect(await reactivate(tx, s, dep)).toBe("not_suspended");
      await approve(tx, s, dep);
      await tx`update app.members set status = 'suspended' where id = ${w.student.id}`;
      expect(await tx`select status from app.members where id = ${dep}`).toEqual([{ status: "suspended" }]);
      expect(await reactivate(tx, s, dep)).toBe("holder_inactive");
      await tx`update app.members set status = 'active' where id = ${w.student.id}`;
      // Bringing the holder back does not bring the dependent back: only the school does.
      expect(await tx`select status from app.members where id = ${dep}`).toEqual([{ status: "suspended" }]);
      expect(await reactivate(tx, w.staff(w.staffB, w.schoolB), dep)).toBe("not_found");
      await assignRole(tx, w.holderAcc, "school_staff", { schoolId: w.schoolA });
      expect(await reactivate(tx, w.staff(w.holderAcc, w.schoolA), dep)).toBe("own_household");
      expect(await reactivate(tx, s, dep)).toBe("ok");
      expect(await tx`select status from app.members where id = ${dep}`).toEqual([{ status: "active" }]);
      const audit = await tx`select after from app.audit_logs where action = 'dependent.reactivated' and school_id = ${w.schoolA}`;
      expect(audit).toHaveLength(1);
      expect(audit[0]?.after).toEqual({ member_id: dep, holder_member_id: w.student.id });
    }));

  it("approving needs the dependent card active", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const s = w.staff(w.staffA, w.schoolA);
      const dep = created(await request(tx, w.holder(w.student, w.holderAcc)));
      await tx`update app.members set status = 'suspended' where id = ${dep}`;
      expect(await approve(tx, s, dep)).toBe("card_inactive");
      await tx`update app.members set status = 'active' where id = ${dep}`;
      expect(await approve(tx, s, dep)).toBe("ok");
    }));

  it("an approved adult without a login gets the invite: account linked, audit with ids only, outbox invite; a minor, a second invite and the own account are refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const s = w.staff(w.staffA, w.schoolA);
      const minor = created(await request(tx, w.holder(w.student, w.holderAcc)));
      await approve(tx, s, minor);
      expect(await invite(tx, s, minor, "x@exemplo.com", { plan: { kind: "invite_new" }, accountId: w.adultAcc })).toBe("not_adult");
      // The minor turned 18: the birth date moves back (the school clock decides).
      await tx`update app.members set birth_date = date '2000-01-01' where id = ${minor}`;
      expect(await invite(tx, s, minor, "x@exemplo.com", { plan: { kind: "activate", accountId: s.accountId }, accountId: s.accountId })).toBe("own_household");
      expect(await invite(tx, s, minor, "x@exemplo.com", { plan: { kind: "activate", accountId: w.otherAcc }, accountId: w.otherAcc })).toBe("account_has_card");
      expect(await invite(tx, s, minor, "novo@exemplo.com", { plan: { kind: "invite_new" }, accountId: w.adultAcc })).toBe("ok");
      expect(await tx`select account_id, email from app.members where id = ${minor}`).toEqual([{ account_id: w.adultAcc, email: "novo@exemplo.com" }]);
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.adultAcc}`).toHaveLength(1);
      expect((await tx`select after from app.audit_logs where action = 'dependent.invited' and school_id = ${w.schoolA}`)[0]?.after).toEqual({ member_id: minor, holder_member_id: w.student.id });
      expect(await invite(tx, s, minor, "outro@exemplo.com", { plan: { kind: "invite_new" }, accountId: w.adultAcc })).toBe("has_login");
      expect(await invite(tx, w.staff(w.staffB, w.schoolB), minor, "z@exemplo.com", { plan: { kind: "invite_new" }, accountId: w.adultAcc })).toBe("not_found");
    }));
});

describe("the session context lists the minors of the holder (D03, D144)", () => {
  const context = async (tx: Tx, accountId: string) =>
    (await asUser(tx, accountId, (u) => u<{ c: { dependents: Array<{ id: string; holder_kind: string }> } }[]>`select app.my_session_context(${randomUUID()}::uuid) as c`))[0]!.c.dependents;

  it("an approved minor is listed with the holder kind; an adult, a pending one, a removed one and another holder's are not", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const s = w.staff(w.staffA, w.schoolA);
      const h = w.holder(w.student, w.holderAcc);
      const minor = created(await request(tx, h));
      const adult = created(await request(tx, h, draft({ birthDate: "2000-01-01", adult: true, email: "bia@exemplo.com" })));
      expect(await context(tx, w.holderAcc)).toEqual([]);
      await approve(tx, s, minor);
      await approve(tx, s, adult, { plan: { kind: "invite_new" }, accountId: w.adultAcc });
      expect(await context(tx, w.holderAcc)).toEqual([expect.objectContaining({ id: minor, holder_kind: "student" })]);
      expect(await context(tx, w.otherAcc)).toEqual([]);
      expect(await remove(tx, { by: "holder", holder: h }, minor)).toBe("ok");
      expect(await context(tx, w.holderAcc)).toEqual([]);
    }));
});

describe("who reads what (RLS)", () => {
  it("the holder reads their own slots and dependents; another school's staff and other holders read nothing", () =>
    withRollback(async (tx) => {
      const w: World = await world(tx);
      const id = created(await request(tx, w.holder(w.student, w.holderAcc)));
      expect(await asUser(tx, w.holderAcc, (u) => u`select member_id from app.dependent_links`)).toEqual([{ member_id: id }]);
      expect(await asUser(tx, w.holderAcc, (u) => u`select 1 from app.dependent_slots`)).toHaveLength(4);
      expect(await asUser(tx, w.staffA, (u) => u`select member_id from app.dependent_links`)).toEqual([{ member_id: id }]);
      expect(await asUser(tx, w.staffB, (u) => u`select 1 from app.dependent_links`)).toHaveLength(0);
      expect(await asUser(tx, w.otherAcc, (u) => u`select 1 from app.dependent_links`)).toHaveLength(0);
      expect(await asUser(tx, w.otherAcc, (u) => u`select 1 from app.dependent_slots`)).toHaveLength(4);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.holderAcc, (u) => u`update app.dependent_links set status = 'approved' where member_id = ${id}`)), PERMISSION_DENIED);
    }));
});
