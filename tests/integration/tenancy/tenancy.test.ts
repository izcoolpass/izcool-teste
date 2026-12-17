import { randomBytes, randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSchoolInput } from "@/modules/tenancy/domain/school";
import { conflictFromError, inviteStatuses, requeueInviteSql } from "@/modules/tenancy/infrastructure/privileged-school-store";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { findInvitedCoordinator, insertSchoolWithCoordinator, replaceCoordinatorEmailSql } from "@/modules/tenancy/infrastructure/school-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createSchool } from "../support/fixtures";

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

function input(overrides: Record<string, string> = {}) {
  const t = randomBytes(3).toString("hex");
  return createSchoolInput.parse({
    name: `Colégio Teste ${t}`, slug: `colegio-teste-${t}`, memberCodePrefix: `T${t.slice(0, 4).toUpperCase()}`, planId: "crescimento",
    city: "Sorocaba", state: "SP", networkId: "", whatsapp: "", coordinatorName: "Coordenadora Teste", coordinatorEmail: `coord-${t}@unipass.test`,
    ...overrides,
  });
}

describe("school onboarding transaction (US1.1)", () => {
  it("creates school, settings, invited coordinator, assignment, outbox invite and audit — all at once", () =>
    withRollback(async (tx) => {
      const [admin, coordinator] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await tx`select set_config('request.jwt.claim.sub', ${admin}, true)`;
      const data = input();

      const { schoolId } = await insertSchoolWithCoordinator(executorFor(tx), data, { accountId: coordinator, isNew: true, needsInvite: true }, admin);

      const [school] = await tx`select status, member_limit, member_code_prefix from app.schools where id = ${schoolId}`;
      expect(school).toEqual({ status: "trial", member_limit: 500, member_code_prefix: data.memberCodePrefix });
      expect(await tx`select 1 from app.school_settings where school_id = ${schoolId}`).toHaveLength(1);
      const [account] = await tx`select status, email::text as email from app.accounts where id = ${coordinator}`;
      expect(account).toEqual({ status: "invited", email: data.coordinatorEmail });
      const [role] = await tx`select role, granted_by from app.role_assignments where account_id = ${coordinator} and school_id = ${schoolId}`;
      expect(role).toEqual({ role: "school_admin", granted_by: admin });
      const [invite] = await tx`select topic, status, payload->>'email' as email from app.outbox where dedupe_key = ${`invite:${coordinator}:${schoolId}`}`;
      expect(invite).toEqual({ topic: "auth.invite", status: "pending", email: data.coordinatorEmail });
      const [audit] = await tx`select action, actor_account_id from app.audit_logs where entity_id = ${schoolId}`;
      expect(audit).toEqual({ action: "school.create", actor_account_id: admin });
    }));

  it("a taken slug or prefix fails the whole transaction and maps to the right field", () =>
    withRollback(async (tx) => {
      const [admin, coordinator] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await tx`select set_config('request.jwt.claim.sub', ${admin}, true)`;
      const first = input();
      await insertSchoolWithCoordinator(executorFor(tx), first, { accountId: coordinator, isNew: true, needsInvite: true }, admin);

      const dupSlug = input({ slug: first.slug });
      const slugError = await attempt(tx, (sp) => insertSchoolWithCoordinator(executorFor(sp), dupSlug, { accountId: coordinator, isNew: false, needsInvite: false }, admin)).catch((e: unknown) => e);
      expect(conflictFromError(slugError)).toEqual({ slug: expect.any(Array) });

      const dupPrefix = input({ memberCodePrefix: first.memberCodePrefix });
      const prefixError = await attempt(tx, (sp) => insertSchoolWithCoordinator(executorFor(sp), dupPrefix, { accountId: coordinator, isNew: false, needsInvite: false }, admin)).catch((e: unknown) => e);
      expect(conflictFromError(prefixError)).toEqual({ memberCodePrefix: expect.any(Array) });
      expect(await tx`select 1 from app.schools where slug = ${dupPrefix.slug}`).toHaveLength(0);
    }));

  it("sessions other than the super admin cannot change a school's commercial status (RLS)", () =>
    withRollback(async (tx) => {
      const [coordinator] = users as [string];
      await createAccount(tx, coordinator);
      const school = await createSchool(tx);
      await assignRole(tx, coordinator, "school_admin", { schoolId: school });
      const updated = await asUser(tx, coordinator, (s) => s`update app.schools set status = 'active' where id = ${school} returning id`);
      expect(updated).toHaveLength(0);
    }));
});

describe("coordinator email correction (D113)", () => {
  async function invitedCoordinatorOf(tx: Tx) {
    const [admin, coordinator] = users as [string, string];
    await createAccount(tx, admin);
    await assignRole(tx, admin, "super_admin");
    await tx`select set_config('request.jwt.claim.sub', ${admin}, true)`;
    const data = input();
    const { schoolId } = await insertSchoolWithCoordinator(executorFor(tx), data, { accountId: coordinator, isNew: true, needsInvite: true }, admin);
    return { admin, coordinator, schoolId, oldEmail: data.coordinatorEmail };
  }

  it("swaps the email, retires the pending invite, queues a new one and audits masked emails", () =>
    withRollback(async (tx) => {
      const { coordinator, schoolId, oldEmail } = await invitedCoordinatorOf(tx);
      const fixed = `fixed-${randomBytes(3).toString("hex")}@unipass.test`;

      expect(await findInvitedCoordinator(executorFor(tx), schoolId, coordinator)).toEqual({ email: oldEmail, fullName: "Coordenadora Teste", otherRoles: 0 });
      expect(await replaceCoordinatorEmailSql(executorFor(tx), schoolId, coordinator, fixed)).toBe("ok");

      const [account] = await tx`select email::text as email, status from app.accounts where id = ${coordinator}`;
      expect(account).toEqual({ email: fixed, status: "invited" });
      const invites = await tx`select status, payload->>'email' as email from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${coordinator} order by id`;
      expect(invites).toEqual([{ status: "failed", email: oldEmail }, { status: "pending", email: fixed }]);
      const [audit] = await tx`select before, after, school_id from app.audit_logs where action = 'school.coordinator_email' and entity_id = ${coordinator}`;
      expect(audit).toEqual({ before: { email: `${oldEmail.slice(0, 2)}***@unipass.test` }, after: { email: `fi***@unipass.test` }, school_id: schoolId });
    }));

  it("refuses an activated account, another school's coordinator and an account with other roles", () =>
    withRollback(async (tx) => {
      const { coordinator, schoolId } = await invitedCoordinatorOf(tx);
      const other = await createSchool(tx);
      expect(await findInvitedCoordinator(executorFor(tx), other, coordinator)).toBeNull();
      expect(await replaceCoordinatorEmailSql(executorFor(tx), other, coordinator, "x@unipass.test")).toBe("not_invited");

      await assignRole(tx, coordinator, "school_admin", { schoolId: other });
      expect((await findInvitedCoordinator(executorFor(tx), schoolId, coordinator))?.otherRoles).toBe(1);
      expect(await replaceCoordinatorEmailSql(executorFor(tx), schoolId, coordinator, "x@unipass.test")).toBe("not_invited");

      await tx`update app.role_assignments set status = 'revoked' where account_id = ${coordinator} and school_id = ${other}`;
      await tx`update app.accounts set status = 'active' where id = ${coordinator}`;
      expect(await replaceCoordinatorEmailSql(executorFor(tx), schoolId, coordinator, "x@unipass.test")).toBe("not_invited");
    }));

  it("resending the invite twice leaves exactly one pending auth.invite", () =>
    withRollback(async (tx) => {
      const { coordinator, schoolId } = await invitedCoordinatorOf(tx);
      expect(await requeueInviteSql(executorFor(tx), schoolId, coordinator)).toBe("queued");
      expect(await requeueInviteSql(executorFor(tx), schoolId, coordinator)).toBe("queued");
      const [row] = await tx`select count(*)::int as n from app.outbox where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${coordinator}`;
      expect(row).toEqual({ n: 1 });
    }));

  it("a taken email violates the unique constraint (mapped to CONFLICT by the store)", () =>
    withRollback(async (tx) => {
      const { coordinator, schoolId } = await invitedCoordinatorOf(tx);
      const [taken] = await tx`select email::text as email from app.accounts where id = ${(users as string[])[0]!}`;
      const error = await attempt(tx, (sp) => replaceCoordinatorEmailSql(executorFor(sp), schoolId, coordinator, taken!.email as string)).catch((e: unknown) => e);
      expect((error as { code?: string }).code).toBe("23505");
    }));
});

describe("invite delivery status (read-only, privileged)", () => {
  it("accepts one or many account ids and returns only existing invites", async () => {
    expect(await inviteStatuses([])).toEqual([]);
    expect(await inviteStatuses([randomUUID()])).toEqual([]);
    expect(await inviteStatuses([randomUUID(), randomUUID()])).toEqual([]);
  });
});
