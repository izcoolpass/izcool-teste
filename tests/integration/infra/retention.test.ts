import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eraseMemberSql, retentionCandidatesSql } from "@/modules/membership/infrastructure/erasure-sql";
import { erasedAtInSchool } from "@/modules/membership/infrastructure/privileged-erasure-lookup";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, RAISED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool, createStaff, hex64 } from "../support/fixtures";

/** D56–D60, D100 — retention and erasure (migration 0026). Every test rolls back except the last one, which cleans up. */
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

const TWO_YEARS_AGO = new Date(Date.now() - 730 * 86_400_000).toISOString();

/** A card whose link ended at `closedAt` (status change first, so the trigger's own stamp is replaced). */
async function closedMember(tx: Tx, school: string, closedAt: string, options: { kind?: "student" | "employee" | "dependent"; cpfDigest?: string } = {}) {
  const m = await createMember(tx, school, { ...options, status: options.kind === "employee" ? "dismissed" : "cancelled" });
  await tx`update app.members set closed_at = ${closedAt}::timestamptz where id = ${m.id}`;
  return m;
}

async function superAdmin(tx: Tx): Promise<string> {
  const id = users[0]!;
  await createAccount(tx, id);
  await assignRole(tx, id, "super_admin");
  return id;
}

/** One approved redemption of `member`, with the member_code snapshot the counter writes. */
async function redemption(tx: Tx, school: string, member: { id: string; member_code: string }) {
  const partner = await createPartner(tx);
  const partnership = await createPartnership(tx, school, partner);
  const benefit = await createBenefit(tx, partnership, school, partner);
  const staff = await createStaff(tx, partner);
  const [r] = await tx<{ id: string }[]>`
    insert into app.redemptions (school_id, partner_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status, photo_confirmed, saved_amount)
    values (${school}, ${partner}, ${benefit}, ${member.id}, 'student', ${member.member_code}, ${staff}, 'cpf', 'approved', true, 12.5)
    returning id`;
  return r!.id;
}

const erase = (tx: Tx, memberId: string, reason: "retention" | "data_subject_request", actor: string | null = null, justification: string | null = null) =>
  eraseMemberSql(executorFor(tx), { memberId }, reason, justification, actor);

describe("retention candidates (D56)", () => {
  it("a link that ended before midnight (São Paulo) 12 months ago is due; one second later is not", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      // p_today 2026-06-15 → cutoff 2025-06-15 00:00 in São Paulo = 03:00 UTC.
      const due = await closedMember(tx, school, "2025-06-15T02:59:59Z");
      const notYet = await closedMember(tx, school, "2025-06-15T03:00:00Z");
      const employee = await closedMember(tx, school, "2024-01-01T12:00:00Z", { kind: "employee" });
      await createMember(tx, school); // active: never a candidate
      const rows = await tx<{ member_id: string }[]>`select member_id from app_private.retention_candidates('2026-06-15') where school_id = ${school}`;
      expect(rows.map((r) => r.member_id).sort()).toEqual([due.id, employee.id].sort());
      expect(rows.map((r) => r.member_id)).not.toContain(notYet.id);
    }));

  it("the list carries school, code, kind, status and closing date, never the name or the CPF", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const m = await closedMember(tx, school, TWO_YEARS_AGO);
      const { total, rows } = await retentionCandidatesSql(executorFor(tx), 10_000);
      const row = rows.find((r) => r.memberId === m.id);
      expect(total).toBeGreaterThanOrEqual(1);
      expect(row).toEqual({ memberId: m.id, schoolName: expect.stringMatching(/^Escola /), memberCode: m.member_code, kind: "student", status: "cancelled", closedAt: expect.any(String) });
      expect(new Date(row!.closedAt).toISOString()).toBe(TWO_YEARS_AGO);
    }));
});

describe("erase_member (D57–D59, BIZ-6)", () => {
  it("writes the tombstone, deletes the row, keeps the redemption without member_id or member_code", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const digest = hex64();
      // The photo is sent while the card is active (the trigger requires it); then the link ends.
      const m = await createMember(tx, school, { cpfDigest: digest });
      const path = `${m.id}/${randomUUID()}.webp`;
      await tx`insert into app.member_photos (member_id, school_id, storage_path) values (${m.id}, ${school}, ${path})`;
      await tx`update app.members set status = 'cancelled' where id = ${m.id}`;
      await tx`update app.members set closed_at = ${TWO_YEARS_AGO}::timestamptz where id = ${m.id}`;
      const redemptionId = await redemption(tx, school, m);

      expect(await erase(tx, m.id, "retention")).toEqual({ erased: 1, photoPaths: [path], accountIds: [] });

      expect(await tx`select 1 from app.members where id = ${m.id}`).toHaveLength(0);
      expect(await tx`select 1 from app.member_photos where member_id = ${m.id}`).toHaveLength(0);
      const [tomb] = await tx`select member_code, kind::text as kind, reason::text as reason, erased_by from app.member_erasures where school_id = ${school} and cpf_digest = ${digest}`;
      expect(tomb).toEqual({ member_code: m.member_code, kind: "student", reason: "retention", erased_by: null });
      const [r] = await tx`select member_id, member_code, member_kind::text as kind, saved_amount::text as saved from app.redemptions where id = ${redemptionId}`;
      expect(r).toEqual({ member_id: null, member_code: null, kind: "student", saved: "12.50" });
      const [audit] = await tx`select school_id, after, justification from app.audit_logs where action = 'member.erase' and entity_id = ${m.id}`;
      expect(audit).toEqual({ school_id: school, after: { kind: "student", reason: "retention", with_holder: false }, justification: null });
    }));

  it("refuses reason retention for an active card or one that ended less than 12 months ago", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const active = await createMember(tx, school);
      const recent = await createMember(tx, school, { status: "graduated" });
      await expectPgError(attempt(tx, (sp) => erase(sp, active.id, "retention")), RAISED, /retention period is not over/);
      await expectPgError(attempt(tx, (sp) => erase(sp, recent.id, "retention")), RAISED, /retention period is not over/);
      expect(await tx`select 1 from app.members where id in ${tx([active.id, recent.id])}`).toHaveLength(2);
      await expectPgError(attempt(tx, (sp) => erase(sp, randomUUID(), "retention")), RAISED, /member not found/);
    }));

  it("a data-subject request erases any status, needs a super admin and a justification", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const staff = users[1]!;
      const school = await createSchool(tx);
      await createAccount(tx, staff);
      await assignRole(tx, staff, "school_admin", { schoolId: school });
      const m = await createMember(tx, school);

      await expectPgError(attempt(tx, (sp) => erase(sp, m.id, "data_subject_request", staff, "Pedido do titular")), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => erase(sp, m.id, "data_subject_request", admin, " ")), RAISED, /needs a justification/);
      await expectPgError(attempt(tx, (sp) => erase(sp, m.id, "data_subject_request", admin, "x".repeat(501))), RAISED, /too long/);
      await expectPgError(attempt(tx, (sp) => erase(sp, m.id, "data_subject_request", null, "Pedido do titular")), RAISED, /by a person/);

      expect(await erase(tx, m.id, "data_subject_request", admin, "Pedido por e-mail")).toEqual({ erased: 1, photoPaths: [], accountIds: [] });
      const [tomb] = await tx`select reason::text as reason, erased_by from app.member_erasures where school_id = ${school}`;
      expect(tomb).toEqual({ reason: "data_subject_request", erased_by: admin });
      const [audit] = await tx`select justification from app.audit_logs where action = 'member.erase' and entity_id = ${m.id}`;
      expect(audit?.justification).toBe("Pedido por e-mail");
    }));

  it("a holder goes with its dependents (their links hold its slots), each with a tombstone", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const holder = await createMember(tx, school);
      const dep = await createMember(tx, school, { kind: "dependent" });
      const [slot] = await tx`select id from app.dependent_slots where holder_member_id = ${holder.id} and slot_index = 1`;
      await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${school}, ${slot!.id}, ${holder.id}, 'filho')`;
      await tx`update app.members set status = 'graduated' where id = ${holder.id}`; // D18: the dependent is cancelled too
      await tx`update app.members set closed_at = ${TWO_YEARS_AGO}::timestamptz where id = ${holder.id}`;

      expect(await erase(tx, holder.id, "retention")).toMatchObject({ erased: 2 });
      expect(await tx`select 1 from app.members where id in ${tx([holder.id, dep.id])}`).toHaveLength(0);
      expect(await tx`select 1 from app.dependent_slots where holder_member_id = ${holder.id}`).toHaveLength(0);
      const tombs = await tx`select kind::text as kind from app.member_erasures where school_id = ${school} order by kind`;
      expect(tombs.map((t) => t.kind)).toEqual(["dependent", "student"]);
      const audits = await tx`select after->>'with_holder' as with_holder from app.audit_logs where action = 'member.erase' and entity_id in ${tx([holder.id, dep.id])} order by 1`;
      expect(audits.map((a) => a.with_holder)).toEqual(["false", "true"]);
    }));

  it("reports the login accounts left with no other card and no role, never a kept one", () =>
    withRollback(async (tx) => {
      const [, orphan, withCard, withRole] = users as [string, string, string, string];
      for (const id of [orphan, withCard, withRole]) await createAccount(tx, id);
      await assignRole(tx, withRole, "school_staff", { schoolId: await createSchool(tx) });
      const school = await createSchool(tx);
      await createMember(tx, await createSchool(tx), { accountId: withCard }); // an active card elsewhere keeps the login
      const a = await closedMember(tx, school, TWO_YEARS_AGO);
      const b = await closedMember(tx, school, TWO_YEARS_AGO);
      const c = await closedMember(tx, school, TWO_YEARS_AGO);
      await tx`update app.members set account_id = ${orphan} where id = ${a.id}`;
      await tx`update app.members set account_id = ${withCard} where id = ${b.id}`;
      await tx`update app.members set account_id = ${withRole} where id = ${c.id}`;
      expect(await erase(tx, a.id, "retention")).toMatchObject({ accountIds: [orphan] });
      expect(await erase(tx, b.id, "retention")).toMatchObject({ accountIds: [] });
      expect(await erase(tx, c.id, "retention")).toMatchObject({ accountIds: [] });
      const [audit] = await tx`select entity_id, after->>'reason' as reason from app.audit_logs where action = 'account.erase' and entity_id = ${orphan}`;
      expect(audit).toMatchObject({ reason: "retention" });
    }));

  it("a person erased, registered again and erased again keeps one refreshed tombstone", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const digest = hex64();
      const first = await closedMember(tx, school, TWO_YEARS_AGO, { cpfDigest: digest });
      await erase(tx, first.id, "retention");
      const again = await closedMember(tx, school, TWO_YEARS_AGO, { cpfDigest: digest });
      await erase(tx, again.id, "retention");
      const tombs = await tx`select member_code from app.member_erasures where school_id = ${school} and cpf_digest = ${digest}`;
      expect(tombs).toEqual([{ member_code: again.member_code }]);
    }));

  it("erases by member code, resolved in the same statement", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      const m = await closedMember(tx, school, TWO_YEARS_AGO);
      expect(await eraseMemberSql(executorFor(tx), { memberCode: m.member_code }, "retention", null, null)).toMatchObject({ erased: 1 });
      await expectPgError(attempt(tx, (sp) => eraseMemberSql(executorFor(sp), { memberCode: "ZZZZ-22222" }, "retention", null, null)), RAISED, /member not found/);
    }));
});

describe("privileges", () => {
  it("no session can execute the retention functions, not even the super admin's", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const school = await createSchool(tx);
      const m = await closedMember(tx, school, TWO_YEARS_AGO);
      await expectPgError(asUser(tx, admin, (sp) => sp`select app_private.erase_member(${m.id}::uuid, 'retention', null, null)`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin, (sp) => sp`select * from app_private.retention_candidates()`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin, (sp) => sp`select app_private.retention_cutoff(current_date)`), PERMISSION_DENIED);
      const [grants] = await tx`
        select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authd, bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'app_private' and p.proname in ('erase_member', 'retention_candidates', 'retention_cutoff')`;
      expect(grants).toEqual({ authd: false, anon: false });
    }));
});

describe("returning-member notice after an erasure (US3.1)", () => {
  it("erasedAtInSchool sees the tombstone of that school only", async () => {
    const tx = sql as unknown as Tx;
    const [school, other] = [await createSchool(tx), await createSchool(tx)];
    const digest = hex64();
    try {
      await sql`insert into app.member_erasures (school_id, cpf_digest, member_code, kind, reason) values (${school}, ${digest}, 'TEST-22222', 'student', 'retention')`;
      expect(await erasedAtInSchool(school, digest)).toEqual(expect.any(String));
      expect(await erasedAtInSchool(other, digest)).toBeNull();
      expect(await erasedAtInSchool(school, hex64())).toBeNull();
    } finally {
      await sql`delete from app.member_erasures where school_id in ${sql([school, other])}`;
      await sql`delete from app.school_settings where school_id in ${sql([school, other])}`;
      await sql`delete from app.schools where id in ${sql([school, other])}`;
    }
  });
});
