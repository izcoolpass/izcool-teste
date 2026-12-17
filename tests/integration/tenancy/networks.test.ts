import { randomBytes } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNetworkInput } from "@/modules/tenancy/domain/network";
import { acceptRoleInvitationSql } from "@/modules/tenancy/infrastructure/role-invitation-sql";
import { findInvitedAdmin, networkScope, replaceInvitedEmailSql, requeueInvitedSql } from "@/modules/tenancy/infrastructure/invite-scope-sql";
import { addNetworkAdminSql, insertNetworkWithAdmin, removeNetworkAdminSql, renameNetworkSql } from "@/modules/tenancy/infrastructure/network-admin-sql";
import { listNetworks, networkAdminDetail } from "@/modules/tenancy/infrastructure/network-admin-queries";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createNetwork, createSchool } from "../support/fixtures";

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

const tag = () => randomBytes(3).toString("hex");
const input = () => {
  const t = tag();
  return createNetworkInput.parse({ name: `Rede Teste ${t}`, slug: `rede-teste-${t}`, adminName: "Administradora Teste", adminEmail: `rede-${t}@unipass.test` });
};

/** A super admin acting, and one network with its first (invited) administrator. */
async function networkWithAdmin(tx: Tx) {
  const [actor, first, second] = users as [string, string, string];
  await createAccount(tx, actor);
  await assignRole(tx, actor, "super_admin");
  await tx`select set_config('request.jwt.claim.sub', ${actor}, true)`;
  const data = input();
  const { networkId } = await insertNetworkWithAdmin(executorFor(tx), data, { accountId: first, isNew: true, needsInvite: true }, actor);
  return { actor, first, second, networkId, data, ex: executorFor(tx) };
}

describe("network creation (D146)", () => {
  it("writes network, invited admin, role, outbox invite and audit in one go", () =>
    withRollback(async (tx) => {
      const { actor, first, networkId, data } = await networkWithAdmin(tx);
      expect((await tx`select name, slug, status from app.networks where id = ${networkId}`)[0]).toEqual({ name: data.name, slug: data.slug, status: "active" });
      expect((await tx`select status, email::text as email from app.accounts where id = ${first}`)[0]).toEqual({ status: "invited", email: data.adminEmail });
      expect((await tx`select role, granted_by, status from app.role_assignments where account_id = ${first} and network_id = ${networkId}`)[0]).toEqual({ role: "network_admin", granted_by: actor, status: "active" });
      expect((await tx`select topic, status from app.outbox where dedupe_key = ${`invite:${first}:${networkId}`}`)[0]).toEqual({ topic: "auth.invite", status: "pending" });
      expect((await tx`select action, actor_account_id, entity from app.audit_logs where entity_id = ${networkId}`)[0]).toEqual({ action: "network.create", actor_account_id: actor, entity: "network" });
    }));

  it("a taken slug is a unique violation", () =>
    withRollback(async (tx) => {
      const { actor, second, data, ex } = await networkWithAdmin(tx);
      await tx`savepoint s1`;
      await expect(insertNetworkWithAdmin(ex, input_with_slug(data.slug), { accountId: second, isNew: false, needsInvite: false }, actor)).rejects.toMatchObject({ code: "23505", constraint_name: expect.stringContaining("slug") });
      await tx`rollback to savepoint s1`;
    }));
});

const input_with_slug = (slug: string) => createNetworkInput.parse({ ...input(), slug });

describe("network administrators (D146)", () => {
  it("adds a second admin, removes one, refuses to remove the last and re-activates a returning admin", () =>
    withRollback(async (tx) => {
      const { actor, first, second, networkId, ex } = await networkWithAdmin(tx);
      expect(await removeNetworkAdminSql(ex, networkId, first, "Único administrador da rede")).toBe("last_admin");

      await createAccount(tx, second, "active");
      // D175: an ACTIVE account is invited; the role exists only after it accepts.
      expect(await addNetworkAdminSql(ex, networkId, { adminName: "Segundo", adminEmail: "x@unipass.test" }, { accountId: second, isNew: false, needsInvite: false }, actor)).toBe("ok");
      expect(await addNetworkAdminSql(ex, networkId, { adminName: "Segundo", adminEmail: "x@unipass.test" }, { accountId: second, isNew: false, needsInvite: false }, actor)).toBe("already_invited");
      expect(await tx`select 1 from app.role_assignments where network_id = ${networkId} and status = 'active'`).toHaveLength(1);
      const [invitation] = await tx<{ id: string }[]>`select id from app.role_invitations where account_id = ${second} and network_id = ${networkId} and status = 'pending'`;
      await tx`select set_config('request.jwt.claim.sub', ${second}, true)`;
      expect(await acceptRoleInvitationSql(ex, invitation!.id, second)).toBe("ok");
      await tx`select set_config('request.jwt.claim.sub', ${actor}, true)`;
      expect(await addNetworkAdminSql(ex, networkId, { adminName: "Segundo", adminEmail: "x@unipass.test" }, { accountId: second, isNew: false, needsInvite: false }, actor)).toBe("already_admin");
      expect(await tx`select 1 from app.role_assignments where network_id = ${networkId} and status = 'active'`).toHaveLength(2);

      expect(await removeNetworkAdminSql(ex, networkId, first, "Saiu da rede em novembro")).toBe("ok");
      expect((await tx`select status from app.role_assignments where account_id = ${first} and network_id = ${networkId}`)[0]).toEqual({ status: "revoked" });
      expect((await tx`select justification, before from app.audit_logs where action = 'network.admin_remove' and entity_id = ${networkId}`)[0]).toEqual({ justification: "Saiu da rede em novembro", before: { accountId: first } });
      // The removed, still-invited admin holds no other role: the pending invite must not go out.
      expect((await tx`select status from app.outbox where dedupe_key = ${`invite:${first}:${networkId}`}`)[0]).toEqual({ status: "failed" });
      expect(await removeNetworkAdminSql(ex, networkId, second, "Agora é o último da rede")).toBe("last_admin");

      expect(await addNetworkAdminSql(ex, networkId, { adminName: "Primeira", adminEmail: "y@unipass.test" }, { accountId: first, isNew: false, needsInvite: true }, actor)).toBe("ok"); // still 'invited': D175 keeps the activation flow
      expect((await tx`select status from app.role_assignments where account_id = ${first} and network_id = ${networkId}`)[0]).toEqual({ status: "active" });
      // A suspended administrator does not count: removing the only one who can log in is refused.
      await tx`update app.accounts set status = 'suspended' where id = ${second}`;
      expect(await removeNetworkAdminSql(ex, networkId, first, "A outra conta está suspensa")).toBe("last_admin");
    }));

  it("an account that is not admin of this network is refused (IDOR)", () =>
    withRollback(async (tx) => {
      const { actor, first, second, networkId, ex } = await networkWithAdmin(tx);
      const other = await createNetwork(tx);
      await createAccount(tx, second, "active");
      await assignRole(tx, second, "network_admin", { networkId: other });
      expect(await removeNetworkAdminSql(ex, networkId, second, "Tentativa em outra rede")).toBe("not_admin");
      expect(await findInvitedAdmin(ex, networkScope(other), first)).toBeNull();
      expect(await requeueInvitedSql(ex, networkScope(other), first)).toBe("not_invited");
      expect(await replaceInvitedEmailSql(ex, networkScope(other), first, "z@unipass.test")).toBe("not_invited");
      expect(await addNetworkAdminSql(ex, "00000000-0000-4000-8000-000000000000", { adminName: "Fulano", adminEmail: "f@unipass.test" }, { accountId: second, isNew: false, needsInvite: false }, actor)).toBe("not_found");
    }));

  it("resend works only while invited and leaves one pending invite", () =>
    withRollback(async (tx) => {
      const { first, networkId, ex } = await networkWithAdmin(tx);
      expect(await requeueInvitedSql(ex, networkScope(networkId), first)).toBe("queued");
      expect(await requeueInvitedSql(ex, networkScope(networkId), first)).toBe("queued");
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${first}`).toHaveLength(1);
      expect(await tx`select 1 from app.audit_logs where action = 'network.invite_resend' and entity_id = ${networkId}`).toHaveLength(2);
      await tx`update app.accounts set status = 'active' where id = ${first}`;
      expect(await requeueInvitedSql(ex, networkScope(networkId), first)).toBe("not_invited");
    }));

  it("correcting the e-mail moves the pending invite, audits masked e-mails and refuses a shared account", () =>
    withRollback(async (tx) => {
      const { first, networkId, data, ex } = await networkWithAdmin(tx);
      const fixed = `fixed-${tag()}@unipass.test`;
      expect(await replaceInvitedEmailSql(ex, networkScope(networkId), first, fixed)).toBe("ok");
      expect((await tx`select email::text as email from app.accounts where id = ${first}`)[0]).toEqual({ email: fixed });
      expect(await tx`select status, payload->>'email' as email from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${first} order by id`).toEqual([
        { status: "failed", email: data.adminEmail },
        { status: "pending", email: fixed },
      ]);
      const [audit] = await tx`select before, after from app.audit_logs where action = 'network.admin_email' and entity_id = ${networkId}`;
      expect(audit).toEqual({ before: { accountId: first, email: `${data.adminEmail.slice(0, 2)}***@unipass.test` }, after: { accountId: first, email: "fi***@unipass.test" } });

      const school = await createSchool(tx);
      await assignRole(tx, first, "school_admin", { schoolId: school });
      expect((await findInvitedAdmin(ex, networkScope(networkId), first))?.otherRoles).toBe(1);
      expect(await replaceInvitedEmailSql(ex, networkScope(networkId), first, "w@unipass.test")).toBe("not_invited");
    }));
});

describe("network rename and reads (D146)", () => {
  it("rename audits before/after with the reason and refuses the same name", () =>
    withRollback(async (tx) => {
      const { networkId, data, ex } = await networkWithAdmin(tx);
      expect(await renameNetworkSql(ex, networkId, data.name, "Mesmo nome da rede")).toBe("unchanged");
      expect(await renameNetworkSql(ex, networkId, "Rede Renomeada", "Mudança de marca da rede")).toBe("ok");
      expect((await tx`select before, after, justification from app.audit_logs where action = 'network.rename' and entity_id = ${networkId}`)[0]).toEqual({
        before: { name: data.name }, after: { name: "Rede Renomeada" }, justification: "Mudança de marca da rede",
      });
      expect(await renameNetworkSql(ex, "00000000-0000-4000-8000-000000000000", "Qualquer nome", "Rede que não existe")).toBe("not_found");
    }));
});

/** The super admin's reads open their own transaction, so their fixtures are committed and removed afterwards. */
describe("network reads (D146)", () => {
  let w: { superAdmin: string; admin: string; network: string; school: string };
  beforeAll(async () => {
    const [superAdmin, admin] = [users[11]!, users[10]!];
    w = await sql.begin(async (tx) => {
      await createAccount(tx, superAdmin);
      await createAccount(tx, admin, "invited");
      await assignRole(tx, superAdmin, "super_admin");
      const network = await createNetwork(tx);
      await assignRole(tx, admin, "network_admin", { networkId: network });
      const school = await createSchool(tx, { networkId: network });
      return { superAdmin, admin, network, school };
    });
  });
  afterAll(async () => {
    await sql`delete from app.role_assignments where account_id in ${sql([w.superAdmin, w.admin])}`;
    await sql`delete from app.school_settings where school_id = ${w.school}`;
    await sql`delete from app.schools where id = ${w.school}`;
    await sql`delete from app.networks where id = ${w.network}`;
    await sql`delete from app.accounts where id in ${sql([w.superAdmin, w.admin])}`;
  });

  it("the list counts units and active admins; the detail lists schools and admins", async () => {
    expect((await listNetworks({ accountId: w.superAdmin })).find((n) => n.id === w.network)).toMatchObject({ units: 1, admins: 1, status: "active" });
    const detail = await networkAdminDetail({ accountId: w.superAdmin }, w.network);
    expect(detail?.schools.map((s) => s.id)).toEqual([w.school]);
    expect(detail?.adminRows).toMatchObject([{ accountId: w.admin, accountStatus: "invited", otherRoles: 0 }]);
    expect(await networkAdminDetail({ accountId: w.superAdmin }, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("a network admin session cannot list other networks as the super admin does", async () => {
    const own = await listNetworks({ accountId: w.admin });
    expect(own.every((n) => n.id === w.network)).toBe(true);
  });
});
