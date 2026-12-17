import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNetworkInput } from "@/modules/tenancy/domain/network";
import { addManagerSql } from "@/modules/tenancy/infrastructure/manager-sql";
import { addNetworkAdminSql, insertNetworkWithAdmin } from "@/modules/tenancy/infrastructure/network-admin-sql";
import { acceptRoleInvitationSql, declineRoleInvitationSql, resendRoleInvitationSql, revokeInviteSql } from "@/modules/tenancy/infrastructure/role-invitation-sql";
import { openClosureRequestSql, submitClosureSql } from "@/modules/membership/infrastructure/account-closure-sql";
import { concludeClosureSql } from "@/modules/support/infrastructure/closure-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createNetwork, createPartner, createSchool } from "../support/fixtures";

/** D175 — an existing active account is invited and holds the role only after accepting. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const WHO = { name: "Paulo Dias", email: "paulo-d175@unipass.test" };
const ACTIVE = { isNew: false, needsInvite: false };
const actAs = (tx: Tx, id: string) => tx`select set_config('request.jwt.claim.sub', ${id}, true)`;

/** users[0] super admin (acting), users[1] the invited active account, users[2] a stranger. */
async function world(tx: Tx) {
  const [boss, person, other] = users as [string, string, string];
  await createAccount(tx, boss);
  await assignRole(tx, boss, "super_admin");
  await createAccount(tx, person);
  await createAccount(tx, other);
  await actAs(tx, boss);
  return { boss, person, other, ex: executorFor(tx) };
}
const roles = (tx: Tx, id: string) => tx`select role::text as role, school_id, network_id, partner_id, status::text as status, granted_by from app.role_assignments where account_id = ${id}`;
const pending = async (tx: Tx, id: string) => (await tx<{ id: string }[]>`select id from app.role_invitations where account_id = ${id} and status = 'pending'`)[0]!.id;
const mails = (tx: Tx, status = "pending") => tx<{ payload: { to: string; data: Record<string, string> } }[]>`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'role_invitation' and status = ${status}`;
const personEmail = async (tx: Tx, id: string) => (await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${id}`)[0]!.email;

describe("invitation before acceptance", () => {
  it("holds no role and no scope access; the mail goes to the account's e-mail without a token; accepting grants only that scope", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const [schoolA, schoolB] = [await createSchool(tx), await createSchool(tx)];
      expect(await addManagerSql(ex, "school", schoolA, WHO, { accountId: person, ...ACTIVE }, boss)).toBe("ok");
      expect(await roles(tx, person)).toHaveLength(0);
      expect(await asUser(tx, person, (sp) => sp`select id from app.schools where id = ${schoolA}`)).toHaveLength(0);
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${person}`).toHaveLength(0);
      const [mail] = await mails(tx);
      expect(mail!.payload.to).toBe(await personEmail(tx, person));
      expect(mail!.payload.data).toMatchObject({ scopeName: expect.any(String), deadline: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/), access: expect.any(String) });
      expect(JSON.stringify(mail!.payload)).not.toMatch(/token/i);
      expect(await tx`select action, school_id from app.audit_logs where action = 'school.admin_invite' and entity_id = ${schoolA}`).toEqual([{ action: "school.admin_invite", school_id: schoolA }]);

      const id = await pending(tx, person);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("ok");
      expect(await roles(tx, person)).toEqual([{ role: "school_admin", school_id: schoolA, network_id: null, partner_id: null, status: "active", granted_by: boss }]);
      expect(await asUser(tx, person, (sp) => sp`select id from app.schools where id = ${schoolA}`)).toHaveLength(1);
      expect(await asUser(tx, person, (sp) => sp`select id from app.schools where id = ${schoolB}`)).toHaveLength(0);
      expect(await tx`select status::text, decided_at is not null as decided from app.role_invitations where id = ${id}`).toEqual([{ status: "accepted", decided: true }]);
      expect(await tx`select actor_account_id, school_id from app.audit_logs where action = 'school.admin_accept' and entity_id = ${schoolA}`).toEqual([{ actor_account_id: person, school_id: schoolA }]);
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("not_found");
    }));

  it("a second invitation while one waits (expired too) is refused", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const school = await createSchool(tx);
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      expect(await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss)).toBe("already_invited");
      await tx`update app.role_invitations set expires_at = now() - interval '1 day' where account_id = ${person}`;
      expect(await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss)).toBe("already_invited");
      expect(await tx`select 1 from app.role_invitations where account_id = ${person}`).toHaveLength(1);
    }));

  it("a new or never-activated account keeps today's flow: role at once and the activation mail", () =>
    withRollback(async (tx) => {
      const { boss, ex } = await world(tx);
      const school = await createSchool(tx);
      expect(await addManagerSql(ex, "school", school, WHO, { accountId: users[3]!, isNew: true, needsInvite: true }, boss)).toBe("ok");
      expect(await roles(tx, users[3]!)).toHaveLength(1);
      expect(await tx`select 1 from app.role_invitations where account_id = ${users[3]!}`).toHaveLength(0);
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${users[3]!}`).toHaveLength(1);
    }));

  it("creating a network with an active account: the network exists, the role waits for the acceptance", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const input = createNetworkInput.parse({ name: "Rede D175", slug: `rede-d175-${Date.now()}`, adminName: "Paulo Dias", adminEmail: WHO.email });
      const { networkId } = await insertNetworkWithAdmin(ex, input, { accountId: person, ...ACTIVE }, boss);
      expect(await roles(tx, person)).toHaveLength(0);
      expect(await tx`select role::text from app.role_invitations where account_id = ${person} and network_id = ${networkId} and status = 'pending'`).toEqual([{ role: "network_admin" }]);
      expect(await tx`select action from app.audit_logs where entity_id = ${networkId} order by seq`).toEqual([{ action: "network.admin_invite" }, { action: "network.create" }]);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, await pending(tx, person), person)).toBe("ok");
      expect(await roles(tx, person)).toMatchObject([{ role: "network_admin", network_id: networkId, status: "active" }]);
    }));
});

describe("who may decide, and when", () => {
  it("another account cannot accept or decline (IDOR); nothing changes", () =>
    withRollback(async (tx) => {
      const { boss, person, other, ex } = await world(tx);
      await addNetworkAdminSql(ex, await createNetwork(tx), { adminName: "Paulo", adminEmail: WHO.email }, { accountId: person, ...ACTIVE }, boss);
      const id = await pending(tx, person);
      await actAs(tx, other);
      expect(await acceptRoleInvitationSql(ex, id, other)).toBe("not_found");
      expect(await declineRoleInvitationSql(ex, id, other)).toBe("not_found");
      expect(await roles(tx, other)).toHaveLength(0);
      expect(await tx`select status::text from app.role_invitations where id = ${id}`).toEqual([{ status: "pending" }]);
    }));

  it("an expired invitation is refused until a resend renews it with a new mail and retires the old one", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const school = await createSchool(tx);
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      const id = await pending(tx, person);
      await tx`update app.role_invitations set expires_at = now() - interval '1 minute' where id = ${id}`;
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("expired");
      expect(await roles(tx, person)).toHaveLength(0);

      await actAs(tx, boss);
      expect(await resendRoleInvitationSql(ex, id)).toBe("queued");
      expect(await tx`select 1 from app.role_invitations where id = ${id} and expires_at > now() + interval '6 days'`).toHaveLength(1);
      expect(await mails(tx)).toHaveLength(1);
      expect(await mails(tx, "failed")).toHaveLength(1);
      expect(await tx`select 1 from app.audit_logs where action = 'school.admin_invite_resend' and entity_id = ${school}`).toHaveLength(1);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("ok");
      await actAs(tx, boss);
      expect(await resendRoleInvitationSql(ex, id)).toBe("not_pending");
    }));

  it("declining grants nothing and the audit has no school id (the person holds no role there)", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const school = await createSchool(tx);
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      const id = await pending(tx, person);
      await actAs(tx, person);
      expect(await declineRoleInvitationSql(ex, id, person)).toBe("ok");
      expect(await declineRoleInvitationSql(ex, id, person)).toBe("not_found");
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("not_found");
      expect(await roles(tx, person)).toHaveLength(0);
      expect(await tx`select action, entity, school_id, actor_account_id from app.audit_logs where action = 'school.admin_decline' and entity_id = ${school}`).toEqual([{ action: "school.admin_decline", entity: "school", school_id: null, actor_account_id: person }]);
      // Declined, the same person can be invited again.
      await actAs(tx, boss);
      expect(await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss)).toBe("ok");
    }));

  it("a suspended account cannot accept", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      await addManagerSql(ex, "school", await createSchool(tx), WHO, { accountId: person, ...ACTIVE }, boss);
      await tx`update app.accounts set status = 'suspended' where id = ${person}`;
      expect(await acceptRoleInvitationSql(ex, await pending(tx, person), person)).toBe("not_found");
      expect(await roles(tx, person)).toHaveLength(0);
    }));

  it("a role revoked before comes back on acceptance, with the inviter as granted_by", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const school = await createSchool(tx);
      await assignRole(tx, person, "school_admin", { schoolId: school });
      await tx`update app.role_assignments set status = 'revoked' where account_id = ${person}`;
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      expect(await roles(tx, person)).toMatchObject([{ status: "revoked" }]);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, await pending(tx, person), person)).toBe("ok");
      expect(await roles(tx, person)).toEqual([{ role: "school_admin", school_id: school, network_id: null, partner_id: null, status: "active", granted_by: boss }]);
    }));
});

describe("taking an invitation back", () => {
  it("a revoked invitation cannot be accepted", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const school = await createSchool(tx);
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      const id = await pending(tx, person);
      expect(await revokeInviteSql(ex, "school", school, person)).toBe("ok");
      expect(await revokeInviteSql(ex, "school", school, person)).toBe("not_pending");
      expect(await tx`select 1 from app.outbox where status = 'pending' and payload->>'kind' = 'role_invitation' and payload->>'to' = (select email::text from app.accounts where id = ${person})`).toHaveLength(0);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, id, person)).toBe("not_found");
      expect(await roles(tx, person)).toHaveLength(0);
      expect(await tx`select 1 from app.audit_logs where action = 'school.admin_invite_revoke' and entity_id = ${school}`).toHaveLength(1);
    }));

  it("a network's ONLY administrator who never activated loses the role and the activation mail; an active one is never touched", () =>
    withRollback(async (tx) => {
      const { person, ex } = await world(tx);
      const network = await createNetwork(tx);
      await createAccount(tx, users[3]!, "invited");
      await assignRole(tx, users[3]!, "network_admin", { networkId: network });
      await tx`insert into app.outbox (topic, payload) values ('auth.invite', ${JSON.stringify({ account_id: users[3]!, email: "x@unipass.test", full_name: "X" })}::text::jsonb)`;
      expect(await revokeInviteSql(ex, "network", network, users[3]!)).toBe("ok");
      expect(await roles(tx, users[3]!)).toMatchObject([{ status: "revoked" }]);
      expect(await tx`select status from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${users[3]!}`).toEqual([{ status: "failed" }]);
      expect(await tx`select 1 from app.audit_logs where action = 'network.admin_invite_revoke' and entity_id = ${network}`).toHaveLength(1);

      const other = await createNetwork(tx);
      await assignRole(tx, person, "network_admin", { networkId: other });
      expect(await revokeInviteSql(ex, "network", other, person)).toBe("not_pending");
      expect(await roles(tx, person)).toMatchObject([{ status: "active" }]);
    }));

  it("keeps the activation mail when the never-activated account has another card or role", () =>
    withRollback(async (tx) => {
      const { ex } = await world(tx);
      const [network, school] = [await createNetwork(tx), await createSchool(tx)];
      await createAccount(tx, users[3]!, "invited");
      await assignRole(tx, users[3]!, "network_admin", { networkId: network });
      await assignRole(tx, users[3]!, "school_admin", { schoolId: school });
      await tx`insert into app.outbox (topic, payload) values ('auth.invite', ${JSON.stringify({ account_id: users[3]!, email: "x@unipass.test", full_name: "X" })}::text::jsonb)`;
      expect(await revokeInviteSql(ex, "network", network, users[3]!)).toBe("ok");
      expect(await tx`select status from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${users[3]!}`).toEqual([{ status: "pending" }]);
    }));
});

describe("store owner and RLS", () => {
  it("a store owner invitation is audited with the store id and accepted into partner_owner", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      const partner = await createPartner(tx);
      expect(await addManagerSql(ex, "partner", partner, WHO, { accountId: person, ...ACTIVE }, boss)).toBe("ok");
      expect(await tx`select partner_id from app.audit_logs where action = 'partner.owner_invite' and entity_id = ${partner}`).toEqual([{ partner_id: partner }]);
      await actAs(tx, person);
      expect(await acceptRoleInvitationSql(ex, await pending(tx, person), person)).toBe("ok");
      expect(await roles(tx, person)).toMatchObject([{ role: "partner_owner", partner_id: partner, status: "active" }]);
      expect(await tx`select partner_id from app.audit_logs where action = 'partner.owner_accept' and entity_id = ${partner}`).toEqual([{ partner_id: partner }]);
      // Declining a store invitation: no store id in the audit either.
      const second = await createPartner(tx);
      await actAs(tx, boss);
      await addManagerSql(ex, "partner", second, WHO, { accountId: users[2]!, ...ACTIVE }, boss);
      await actAs(tx, users[2]!);
      expect(await declineRoleInvitationSql(ex, await pending(tx, users[2]!), users[2]!)).toBe("ok");
      expect(await tx`select partner_id from app.audit_logs where action = 'partner.owner_decline' and entity_id = ${second}`).toEqual([{ partner_id: null }]);
    }));

  it("sessions read only their own invitations (the super admin reads all) and nobody writes", () =>
    withRollback(async (tx) => {
      const { boss, person, other, ex } = await world(tx);
      const school = await createSchool(tx);
      await addManagerSql(ex, "school", school, WHO, { accountId: person, ...ACTIVE }, boss);
      const id = await pending(tx, person);
      expect(await asUser(tx, person, (sp) => sp`select id from app.role_invitations`)).toEqual([{ id }]);
      expect(await asUser(tx, other, (sp) => sp`select id from app.role_invitations`)).toHaveLength(0);
      expect(await asUser(tx, boss, (sp) => sp`select id from app.role_invitations where id = ${id}`)).toHaveLength(1);
      for (const who of [person, boss]) {
        await expectPgError(attempt(tx, () => asUser(tx, who, (sp) => sp`update app.role_invitations set status = 'accepted', decided_at = now() where id = ${id}`)), PERMISSION_DENIED);
        await expectPgError(attempt(tx, () => asUser(tx, who, (sp) => sp`insert into app.role_invitations (account_id, role, school_id) values (${who}, 'school_admin', ${school})`)), PERMISSION_DENIED);
      }
      await expectPgError(attempt(tx, () => asUser(tx, person, (sp) => sp`delete from app.role_invitations where id = ${id}`)), PERMISSION_DENIED);
    }));
});

describe("account closure (D163)", () => {
  it("concluding a closure revokes the pending invitations too", () =>
    withRollback(async (tx) => {
      const { boss, person, ex } = await world(tx);
      await assignRole(tx, person, "school_staff", { schoolId: await createSchool(tx) });
      await addManagerSql(ex, "school", await createSchool(tx), WHO, { accountId: person, ...ACTIVE }, boss);
      await actAs(tx, person);
      const contact = { name: "Ana", email: "contato@pessoa.test", phone: "+5562999999999", bestTime: null, message: "Quero encerrar a conta." };
      expect(await submitClosureSql(ex, person, () => ({ contact, mail: { to: ["x@izcool.test"], replyTo: contact.email, subject: "Pedido", body: "linha" }, auditAfter: { roles: [], contact_phone: true } }))).toBe("sent");
      expect(await openClosureRequestSql(ex, person)).toBeInstanceOf(Date);
      await actAs(tx, boss);
      const [row] = await tx<{ id: string }[]>`select id from app.account_closure_requests where account_id = ${person}`;
      expect(await concludeClosureSql(ex, { requestId: row!.id, accountId: person }, "Contrato encerrado e conferido.", boss)).toEqual({ kind: "ok", rolesRemoved: 1 });
      expect(await tx`select status::text, decided_at is not null as decided from app.role_invitations where account_id = ${person}`).toEqual([{ status: "revoked", decided: true }]);
    }));
});
