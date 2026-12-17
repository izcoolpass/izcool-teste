import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openClosureRequestSql, submitClosureSql, withdrawClosureSql } from "@/modules/membership/infrastructure/account-closure-sql";
import { cancelClosureSql, concludeClosureSql, findClosureSql, listClosuresSql, openClosureCountSql, progressClosureSql, soleAdminOfSql } from "@/modules/support/infrastructure/closure-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createPartner, createSchool } from "../support/fixtures";

/** D163 — the admin works on closure requests; the sole person in charge of a running scope is never removed. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const REASON = "Contrato encerrado e conferido por telefone.";
const contact = { name: "Ana", email: "contato@pessoa.test", phone: "+5562999999999", bestTime: null, message: "Quero encerrar a conta." };
const actAs = (tx: Tx, id: string) => tx`select set_config('request.jwt.claim.sub', ${id}, true)`;

/** An account with one request sent, then the super admin as the transaction's actor. */
async function requested(tx: Tx, roles: (me: string) => Promise<void>) {
  const exec = executorFor(tx);
  const [me, admin] = [users[0]!, users[1]!];
  await createAccount(tx, me);
  await createAccount(tx, admin);
  await assignRole(tx, admin, "super_admin");
  await roles(me);
  await actAs(tx, me);
  const sent = await submitClosureSql(exec, me, () => ({ contact, mail: { to: ["x@izcool.test"], replyTo: contact.email, subject: "Pedido", body: "linha" }, auditAfter: { roles: [], contact_phone: true } }));
  expect(sent).toBe("sent");
  await actAs(tx, admin);
  const [row] = await tx<{ id: string }[]>`select id from app.account_closure_requests where account_id = ${me}`;
  return { exec, me, admin, target: { requestId: row!.id, accountId: me } };
}
const activeRoles = async (tx: Tx, id: string) => (await tx`select 1 from app.role_assignments where account_id = ${id} and status = 'active'`).length;
const notices = (tx: Tx, kind: string, to = contact.email) => tx<{ payload: { to: string; data: Record<string, string> } }[]>`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = ${kind} and payload::text like ${`%${to}%`}`;

describe("closure desk (D163)", () => {
  it("lists, reads and updates an open request; the audit never keeps the note's text", () =>
    withRollback(async (tx) => {
      const { exec, me, target } = await requested(tx, async (id) => assignRole(tx, id, "school_staff", { schoolId: await createSchool(tx) }));
      expect(await openClosureCountSql(exec)).toBeGreaterThanOrEqual(1);
      expect((await listClosuresSql(exec, 1)).rows.map((r) => r.id)).toContain(target.requestId);
      expect(await progressClosureSql(exec, target, { status: "in_contact", note: "Ligar na sexta" })).toBe(true);
      expect(await findClosureSql(exec, target.requestId)).toMatchObject({ accountId: me, status: "in_contact", internalNote: "Ligar na sexta", contactEmail: contact.email, withdrawn: false, closedAt: null });
      const [audit] = await tx`select after from app.audit_logs where action = 'support.closure_update' and entity_id = ${me}`;
      expect(audit!.after).toEqual({ status: "in_contact", note: true });
      // A request id with somebody else's account matches nothing.
      expect(await progressClosureSql(exec, { ...target, accountId: users[1]! }, { status: "new", note: "" })).toBe(false);
    }));

  it("one open request per account; the person withdraws it and nothing else changes", () =>
    withRollback(async (tx) => {
      const { exec, me, target } = await requested(tx, async (id) => assignRole(tx, id, "school_admin", { schoolId: await createSchool(tx) }));
      await expectPgError(attempt(tx, () => tx`insert into app.account_closure_requests (account_id, contact_name, contact_email, message) values (${me}, 'Ana', 'a@b.test', 'Outra mensagem')`), UNIQUE_VIOLATION);
      await actAs(tx, me);
      expect(await openClosureRequestSql(exec, me)).toBeInstanceOf(Date);
      expect(await withdrawClosureSql(exec, me)).toBe(true);
      expect(await withdrawClosureSql(exec, me)).toBe(false);
      expect(await findClosureSql(exec, target.requestId)).toMatchObject({ status: "cancelled", withdrawn: true, closeReason: null });
      expect(await activeRoles(tx, me)).toBe(1);
    }));

  it("cancelling keeps the access and mails the reason to the login and contact addresses", () =>
    withRollback(async (tx) => {
      const { exec, me, admin, target } = await requested(tx, async (id) => assignRole(tx, id, "school_staff", { schoolId: await createSchool(tx) }));
      expect(await cancelClosureSql(exec, target, REASON, admin)).toBe(true);
      expect(await cancelClosureSql(exec, target, REASON, admin)).toBe(false);
      expect(await activeRoles(tx, me)).toBe(1);
      const [mail] = await notices(tx, "account_closure_cancelled");
      expect(mail!.payload.to).toBe(contact.email);
      const [login] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${me}`;
      expect((await notices(tx, "account_closure_cancelled", login!.email)).map((n) => n.payload.to)).toEqual([login!.email]);
      expect(mail!.payload.data).toEqual({ reason: REASON });
    }));

  it("refuses to remove the only coordinator until there is an active replacement; the members stay", () =>
    withRollback(async (tx) => {
      let school = "";
      const { exec, me, admin, target } = await requested(tx, async (id) => {
        school = await createSchool(tx);
        await assignRole(tx, id, "school_admin", { schoolId: school });
        await createMember(tx, school);
      });
      await tx`insert into auth.sessions (id, user_id) values (gen_random_uuid(), ${me})`;
      const refused = await concludeClosureSql(exec, target, REASON, admin);
      expect(refused).toMatchObject({ kind: "sole_admin", scopes: [{ role: "school_admin" }] });
      expect(await activeRoles(tx, me)).toBe(1);

      // Somebody who never activated the account does not count as a replacement.
      await createAccount(tx, users[2]!, "invited");
      await assignRole(tx, users[2]!, "school_admin", { schoolId: school });
      expect(await soleAdminOfSql(exec, me)).toHaveLength(1);
      await tx`update app.accounts set status = 'active' where id = ${users[2]!}`;

      expect(await concludeClosureSql(exec, target, REASON, admin)).toEqual({ kind: "ok", rolesRemoved: 1 });
      expect(await activeRoles(tx, me)).toBe(0);
      expect(await activeRoles(tx, users[2]!)).toBe(1);
      expect(await tx`select 1 from auth.sessions where user_id = ${me}`).toHaveLength(0);
      expect(await tx`select 1 from app.members where school_id = ${school}`).toHaveLength(1);
      expect(await tx`select 1 from app.accounts where id = ${me}`).toHaveLength(1);
      expect(await notices(tx, "account_closure_concluded")).toHaveLength(1);
      const [audit] = await tx`select actor_account_id, before, justification from app.audit_logs where action = 'support.closure_conclude' and entity_id = ${me}`;
      expect(audit).toMatchObject({ actor_account_id: admin, justification: REASON, before: { roles: [{ role: "school_admin", school_id: school }] } });
      expect(await concludeClosureSql(exec, target, REASON, admin)).toEqual({ kind: "not_open" });
    }));

  it("a cancelled institution and a blocked store no longer hold the person; a running network does", () =>
    withRollback(async (tx) => {
      let partner = "";
      const { exec, me, admin, target } = await requested(tx, async (id) => {
        const school = await createSchool(tx);
        await assignRole(tx, id, "school_admin", { schoolId: school });
        await tx`update app.schools set status = 'cancelled' where id = ${school}`;
        partner = await createPartner(tx);
        await assignRole(tx, id, "partner_owner", { partnerId: partner });
        await assignRole(tx, id, "network_admin", { networkId: await createNetwork(tx) });
      });
      expect((await soleAdminOfSql(exec, me)).map((s) => s.role).sort()).toEqual(["network_admin", "partner_owner"]);
      await asUser(tx, admin, (sp) => sp`select app.set_partner_status(${partner}, 'blocked', 'Contrato encerrado')`);
      expect((await soleAdminOfSql(exec, me)).map((s) => s.role)).toEqual(["network_admin"]);
      expect((await concludeClosureSql(exec, target, REASON, admin)).kind).toBe("sole_admin");
    }));

  it("no session reads the table, not even a super admin's", () =>
    withRollback(async (tx) => {
      const { admin } = await requested(tx, async (id) => assignRole(tx, id, "school_staff", { schoolId: await createSchool(tx) }));
      await expectPgError(asUser(tx, admin, (sp) => sp`select * from app.account_closure_requests`), PERMISSION_DENIED);
    }));
});
