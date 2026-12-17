import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScopedDecider, ScopedHolder, ScopedStaff } from "@/modules/dependents/application/ports";
import type { DependentDraft } from "@/modules/dependents/domain/dependent";
import { approveDependentSql, removeDependentSql } from "@/modules/dependents/infrastructure/decision-sql";
import { requestDependentSql } from "@/modules/dependents/infrastructure/dependent-sql";
import { decideSlotReleaseSql, requestSlotReleaseSql, setSlotSwitchSql } from "@/modules/dependents/infrastructure/slot-request-sql";
import type { Cpf } from "@/shared/domain/cpf";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool, hex64 } from "../support/fixtures";

/** D160 — removal notices, the institution history (audit under RLS) and the requests to free a locked slot. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

async function world(tx: Tx) {
  const [staffA, staffB, holderAcc, otherAcc, admin, adminA, adultAcc] = users as [string, string, string, string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, holderAcc, otherAcc, admin, adminA, adultAcc]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, admin, "super_admin");
  await tx`update app.school_settings set dependents_enabled = true, dependent_slot_requests_enabled = true where school_id = ${schoolA}`;
  const student = await createMember(tx, schoolA, { accountId: holderAcc });
  const other = await createMember(tx, schoolA, { accountId: otherAcc });
  const holder: ScopedHolder = { accountId: holderAcc, requestIp: null, memberId: student.id, schoolId: schoolA };
  const staff = (accountId: string, schoolId: string): ScopedStaff => ({ accountId, requestIp: null, schoolId });
  const decider = (accountId: string, schoolId: string, by: "institution" | "platform" = "institution"): ScopedDecider => ({ accountId, requestIp: null, schoolId, by });
  return { staffA, staffB, holderAcc, otherAcc, admin, adminA, adultAcc, schoolA, schoolB, student, other, holder, staff, decider };
}
type World = Awaited<ReturnType<typeof world>>;

const draft = (): DependentDraft => ({ fullName: "Ana Souza", cpf: "52998224725" as Cpf, birthDate: "2014-03-10", relationship: "filho", relationshipNote: null, email: null, adult: false });

/** A dependent approved (slot 1 locked for 6 months) and removed by the staff; `daysAgo` moves the removal back in time. */
async function lockedSlot(tx: Tx, w: World, daysAgo = 31): Promise<string> {
  const r = await asSystem(tx, w.holderAcc, (sp) => requestDependentSql(executorFor(sp), w.holder, draft(), { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
  if (r.kind !== "created") throw new Error(r.kind);
  await asSystem(tx, w.staffA, (sp) => approveDependentSql(executorFor(sp), w.staff(w.staffA, w.schoolA), r.memberId, null));
  expect(await asSystem(tx, w.staffA, (sp) => removeDependentSql(executorFor(sp), { by: "staff", staff: w.staff(w.staffA, w.schoolA) }, r.memberId, "Saiu da família"))).toBe("ok");
  if (daysAgo > 0) {
    // set_updated_at would put the clock back to now().
    await tx`set local session_replication_role = replica`;
    await tx`update app.dependent_links set updated_at = now() - make_interval(days => ${daysAgo}) where member_id = ${r.memberId}`;
    await tx`set local session_replication_role = origin`;
  }
  return r.memberId;
}

const ask = (tx: Tx, w: World, reason = "Meu filho saiu e a vaga ficou parada", holder = w.holder) =>
  asSystem(tx, holder.accountId, (sp) => requestSlotReleaseSql(executorFor(sp), holder, 1, reason));
const decide = (tx: Tx, d: ScopedDecider, id: string, decision: "approve" | "reject", reason: string | null = null) =>
  asSystem(tx, d.accountId, (sp) => decideSlotReleaseSql(executorFor(sp), d, id, decision, reason));
const createdId = (r: Awaited<ReturnType<typeof ask>>): string => {
  if (r.kind !== "created") throw new Error(`expected created, got ${r.kind}`);
  return r.requestId;
};

describe("removal notices (D160)", () => {
  it("the institution's removal tells the holder with the role and the reason; the dependent's own login too; the holder's own removal tells nobody", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w, 0);
      const notices = await tx`select account_id, title, body from app.notifications where kind = 'dependent_removed' order by title`;
      expect(notices).toEqual([{ account_id: w.holderAcc, title: "Dependente removido", body: "A coordenação removeu Ana dos seus dependentes. Motivo: Saiu da família" }]);
      expect(JSON.stringify(notices)).not.toMatch(/Souza|Pessoa/);

      // Asked again on slot 2, with a login of its own this time, then removed by the platform.
      const again = await asSystem(tx, w.holderAcc, (sp) => requestDependentSql(executorFor(sp), w.holder, draft(), { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
      if (again.kind !== "created") throw new Error(again.kind);
      await tx`update app.members set account_id = ${w.adultAcc} where id = ${again.memberId}`;
      expect(await asSystem(tx, w.admin, (sp) => removeDependentSql(executorFor(sp), { by: "platform", staff: w.staff(w.admin, w.schoolA) }, again.memberId, "Pedido por e-mail ao suporte"))).toBe("ok");
      expect(await tx`select account_id, body from app.notifications where kind = 'dependent_removed' and body like 'A plataforma%' order by account_id`).toHaveLength(2);
      expect((await tx`select after->>'by' as by from app.audit_logs where action = 'dependent.removed' and entity_id = ${again.memberId}`)[0]).toEqual({ by: "platform" });

      await tx`delete from app.notifications where kind = 'dependent_removed'`;
      // Slot 2 is free again (a pending request removed locks nothing): the holder's own withdrawal tells nobody.
      const third = await asSystem(tx, w.holderAcc, (sp) => requestDependentSql(executorFor(sp), w.holder, draft(), { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
      if (third.kind !== "created") throw new Error(third.kind);
      await asSystem(tx, w.holderAcc, (sp) => removeDependentSql(executorFor(sp), { by: "holder", holder: w.holder }, third.memberId, "Desisti do pedido"));
      expect(await tx`select 1 from app.notifications where kind = 'dependent_removed'`).toHaveLength(0);
    }));
});

describe("slot release requests (D160)", () => {
  it("the switch, the 30-day rule and one request per lock", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w, 29);
      expect(await ask(tx, w)).toMatchObject({ kind: "too_soon" });
      await tx`update app.school_settings set dependent_slot_requests_enabled = false where school_id = ${w.schoolA}`;
      expect(await ask(tx, w)).toEqual({ kind: "switch_off" });
      await tx`update app.school_settings set dependent_slot_requests_enabled = true where school_id = ${w.schoolA}`;
      await tx`set local session_replication_role = replica`;
      await tx`update app.dependent_links set updated_at = now() - interval '30 days 1 minute' where holder_member_id = ${w.student.id}`;
      await tx`set local session_replication_role = origin`;
      const id = createdId(await ask(tx, w));
      expect(await ask(tx, w)).toEqual({ kind: "already_requested" });
      const audit = await tx`select after, justification from app.audit_logs where action = 'dependent_slot.requested' and entity_id = ${id}`;
      expect(audit[0]?.justification).toBe("Meu filho saiu e a vaga ficou parada");
      expect(JSON.stringify(audit[0]?.after)).not.toMatch(/Ana|Souza/);
      // Another holder's card never reaches this slot.
      expect(await ask(tx, w, undefined, { ...w.holder, accountId: w.otherAcc })).toEqual({ kind: "not_found" });
    }));

  it("the database keeps one pending request per slot and one per lock, and the reason lengths", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const removed = await lockedSlot(tx, w);
      const id = createdId(await ask(tx, w));
      const [r] = await tx<{ slot_id: string }[]>`select slot_id from app.dependent_slot_requests where id = ${id}`;
      const insert = (lock: string, reason = "Outro motivo longo") => tx`insert into app.dependent_slot_requests (school_id, slot_id, holder_member_id, removed_member_id, lock_until, reason)
        values (${w.schoolA}, ${r!.slot_id}, ${w.student.id}, ${removed}, ${lock}::timestamptz, ${reason})`;
      await expectPgError(attempt(tx, () => insert("2099-01-01")), UNIQUE_VIOLATION, /pending_key/);
      await expectPgError(attempt(tx, () => insert("2099-01-01", "curto")), CHECK_VIOLATION);
      await expectPgError(attempt(tx, () => tx`update app.dependent_slot_requests set status = 'rejected', decided_at = now() where id = ${id}`), CHECK_VIOLATION);
    }));

  it("approve frees the slot at once and tells the holder; a decided request is not decided again", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w);
      const id = createdId(await ask(tx, w));
      // The coordination of this school only (not the secretaria, not another school) is told of the request.
      expect(await tx`select account_id, deep_link from app.notifications where kind = 'dependent_slot_requested'`).toEqual([{ account_id: w.adminA, deep_link: "/instituicao/dependentes?tab=vagas" }]);
      expect(await decide(tx, w.decider(w.adminA, w.schoolB), id, "approve")).toBe("not_found");
      expect(await decide(tx, w.decider(w.adminA, w.schoolA), id, "approve")).toBe("ok");
      expect(await tx`select s.cpf_locked_until from app.dependent_slots s join app.dependent_slot_requests r on r.slot_id = s.id where r.id = ${id}`).toEqual([{ cpf_locked_until: null }]);
      expect(await tx`select title, body from app.notifications where kind = 'dependent_slot_decided' and account_id = ${w.holderAcc}`).toEqual([
        { title: "Vaga liberada", body: "A coordenação liberou a vaga 1 de dependente. Você já pode pedir um dependente nela." },
      ]);
      expect(await decide(tx, w.decider(w.admin, w.schoolA, "platform"), id, "reject", "Mudança de ideia da escola")).toBe("already_decided");
      expect((await tx`select after->>'decision' as decision, after->>'by' as by from app.audit_logs where action = 'dependent_slot.decided' and entity_id = ${id}`)[0]).toEqual({ decision: "approve", by: "institution" });
    }));

  it("reject keeps the lock, tells the holder the reason, and no new request is allowed for that lock; D99 refuses the holder's own family", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w);
      const id = createdId(await ask(tx, w));
      await assignRole(tx, w.holderAcc, "school_admin", { schoolId: w.schoolA });
      expect(await decide(tx, w.decider(w.holderAcc, w.schoolA), id, "reject", "Regra interna da escola")).toBe("own_household");
      expect(await decide(tx, w.decider(w.admin, w.schoolA, "platform"), id, "reject", "Regra interna da escola")).toBe("ok");
      expect(await tx`select 1 from app.dependent_slots s join app.dependent_slot_requests r on r.slot_id = s.id where r.id = ${id} and s.cpf_locked_until > now()`).toHaveLength(1);
      const [n] = await tx`select body from app.notifications where kind = 'dependent_slot_decided' and account_id = ${w.holderAcc}`;
      expect(n?.body).toMatch(/^A plataforma recusou o pedido para liberar a vaga 1\. Motivo: Regra interna da escola\. A vaga libera em \d{2}\/\d{2}\/\d{4}\.$/);
      expect(await ask(tx, w)).toEqual({ kind: "already_requested" });
    }));

  it("RLS: the holder reads their own, the staff of the school read theirs, others nothing; no session writes", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w);
      const id = createdId(await ask(tx, w));
      const read = (account: string) => asUser(tx, account, (u) => u`select id from app.dependent_slot_requests`);
      expect(await read(w.holderAcc)).toEqual([{ id }]);
      expect(await read(w.staffA)).toEqual([{ id }]);
      expect(await read(w.otherAcc)).toHaveLength(0);
      expect(await read(w.staffB)).toHaveLength(0);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.holderAcc, (u) => u`update app.dependent_slot_requests set status = 'approved' where id = ${id}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.holderAcc, (u) => u`delete from app.dependent_slot_requests where id = ${id}`)), PERMISSION_DENIED);
    }));

  it("the switch: the institution's admin and the super admin turn it, the secretaria cannot; audited", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const sw = (d: ScopedDecider, enabled: boolean, reason: string | null = null) =>
        attempt(tx, (sp) => asUser(sp, d.accountId, (u) => setSlotSwitchSql(executorFor(u), d, enabled, reason)));
      expect(await sw(w.decider(w.staffA, w.schoolA), false)).toBe("not_found");
      expect(await sw(w.decider(w.adminA, w.schoolA), false)).toBe("ok");
      expect(await sw(w.decider(w.adminA, w.schoolB), true)).toBe("not_found");
      expect(await sw(w.decider(w.admin, w.schoolA, "platform"), true, "Pedido do contrato")).toBe("ok");
      expect(await tx`select action, justification from app.audit_logs where school_id = ${w.schoolA} and (action = 'dependent_slot.switch' or (action = 'support.school_update' and after ? 'dependent_slot_requests_enabled')) order by seq`).toEqual([
        { action: "dependent_slot.switch", justification: null },
        { action: "support.school_update", justification: "Pedido do contrato" },
      ]);
    }));
});

describe("institution history (D160)", () => {
  it("the staff (secretaria too) read the dependent audit rows of their school only; a suspension with the holder is audited", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await lockedSlot(tx, w);
      await tx`update app.members set status = 'suspended' where id = ${w.student.id}`;
      const read = (account: string) => asUser(tx, account, (u) => u<{ action: string }[]>`select action from app.audit_logs where school_id = ${w.schoolA} order by seq`);
      const mine = (await read(w.staffA)).map((r) => r.action);
      expect(mine).toEqual(expect.arrayContaining(["dependent.requested", "dependent.approved", "dependent.removed"]));
      expect(mine.every((a) => a.startsWith("dependent.") || a.startsWith("dependent_slot."))).toBe(true);
      expect(await read(w.staffB)).toHaveLength(0);
      expect(await read(w.otherAcc)).toHaveLength(0);
    }));

  it("a dependent suspended with the holder gets a `dependent.suspended` row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const r = await asSystem(tx, w.holderAcc, (sp) => requestDependentSql(executorFor(sp), w.holder, draft(), { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
      if (r.kind !== "created") throw new Error(r.kind);
      await asSystem(tx, w.staffA, (sp) => approveDependentSql(executorFor(sp), w.staff(w.staffA, w.schoolA), r.memberId, null));
      await asSystem(tx, w.staffA, (sp) => sp`update app.members set status = 'suspended' where id = ${w.student.id}`);
      const rows = await tx`select after from app.audit_logs where action = 'dependent.suspended' and entity_id = ${r.memberId}`;
      expect(rows).toEqual([{ after: { member_id: r.memberId, holder_member_id: w.student.id, by: "institution" } }]);
    }));
});
