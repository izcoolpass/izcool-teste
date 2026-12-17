import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addManagerSql, storeOwnersSql } from "@/modules/tenancy/infrastructure/manager-sql";
import { acceptRoleInvitationSql } from "@/modules/tenancy/infrastructure/role-invitation-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createSchool } from "../support/fixtures";

/** D165 — a second person in charge, and a blocked store that only comes back with somebody in charge. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const WHO = { name: "Paulo Dias", email: "paulo-d165@unipass.test" };
async function admin(tx: Tx) {
  const id = users[0]!;
  await createAccount(tx, id);
  await assignRole(tx, id, "super_admin");
  await tx`select set_config('request.jwt.claim.sub', ${id}, true)`;
  return id;
}

describe("second person in charge (D165)", () => {
  it("creates the invited account, the role in that scope only, the invite and the audit; twice is refused", () =>
    withRollback(async (tx) => {
      const actor = await admin(tx);
      const [schoolA, schoolB, person] = [await createSchool(tx), await createSchool(tx), users[1]!];
      const add = () => addManagerSql(executorFor(tx), "school", schoolA, WHO, { accountId: person, isNew: true, needsInvite: true }, actor);
      expect(await add()).toBe("ok");
      expect(await add()).toBe("already_admin");
      expect(await tx`select role::text, school_id, granted_by from app.role_assignments where account_id = ${person}`).toEqual([{ role: "school_admin", school_id: schoolA, granted_by: actor }]);
      expect(await tx`select 1 from app.role_assignments where school_id = ${schoolB}`).toHaveLength(0);
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${person}`).toHaveLength(1);
      expect(await tx`select actor_account_id, school_id from app.audit_logs where action = 'school.admin_add' and entity_id = ${schoolA}`).toEqual([{ actor_account_id: actor, school_id: schoolA }]);
      expect(await addManagerSql(executorFor(tx), "school", person, WHO, { accountId: person, isNew: false, needsInvite: false }, actor)).toBe("not_found");
    }));

  it("a person removed before gets the same access back", () =>
    withRollback(async (tx) => {
      const actor = await admin(tx);
      const partner = await createPartner(tx);
      await createAccount(tx, users[1]!);
      await assignRole(tx, users[1]!, "partner_owner", { partnerId: partner });
      await tx`update app.role_assignments set status = 'revoked' where account_id = ${users[1]!}`;
      expect(await storeOwnersSql(executorFor(tx), partner)).toHaveLength(0);
      // D175: the returning person (active account) is invited again; the old row comes back only on acceptance.
      expect(await addManagerSql(executorFor(tx), "partner", partner, WHO, { accountId: users[1]!, isNew: false, needsInvite: false }, actor)).toBe("ok");
      expect(await storeOwnersSql(executorFor(tx), partner)).toHaveLength(0);
      const [invitation] = await tx<{ id: string }[]>`select id from app.role_invitations where account_id = ${users[1]!} and partner_id = ${partner} and status = 'pending'`;
      await tx`select set_config('request.jwt.claim.sub', ${users[1]!}, true)`;
      expect(await acceptRoleInvitationSql(executorFor(tx), invitation!.id, users[1]!)).toBe("ok");
      await tx`select set_config('request.jwt.claim.sub', ${actor}, true)`;
      expect(await asUser(tx, actor, (sp) => storeOwnersSql(executorFor(sp), partner))).toMatchObject([{ accountId: users[1]!, accountStatus: "active" }]);
    }));

  it("a blocked store comes back only with an owner whose account is active", () =>
    withRollback(async (tx) => {
      const actor = await admin(tx);
      const partner = await createPartner(tx);
      const set = (status: string) => asUser(tx, actor, (sp) => sp`select app.set_partner_status(${partner}, ${status}::app.partner_status, 'Motivo do teste')`);
      await set("blocked");
      await expect(attempt(tx, () => set("active"))).rejects.toMatchObject({ code: "P0001", hint: "owner_required" });
      await createAccount(tx, users[1]!, "invited");
      await assignRole(tx, users[1]!, "partner_owner", { partnerId: partner });
      await expect(attempt(tx, () => set("active"))).rejects.toMatchObject({ hint: "owner_required" });
      await tx`update app.accounts set status = 'active' where id = ${users[1]!}`;
      await set("active");
      expect(await tx`select status::text from app.partners where id = ${partner}`).toEqual([{ status: "active" }]);
    }));
});
