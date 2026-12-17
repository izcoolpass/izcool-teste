import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmDeletionSql, deletionBlockerSql, saveDeletionCodeSql } from "@/modules/membership/infrastructure/account-deletion-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor, linkDependent } from "../support/counter";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, RAISED, sql, withRollback } from "../support/db";
import { assignRole, createAccount, createMember, createSchool, hex64 } from "../support/fixtures";

/** D148 — a person deletes their own account with a code from their e-mail. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const RIGHT = hex64();

describe("account deletion (D148)", () => {
  it("a wrong code counts a try and the 5th kills it; the right one erases every card, the dependents and leaves the history anonymous", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const [me, dep] = [users[0]!, users[1]!];
      await createAccount(tx, me);
      await createAccount(tx, dep);
      const [school, other] = [await createSchool(tx), await createSchool(tx)];
      const holder = await createMember(tx, school, { accountId: me });
      const second = await createMember(tx, other, { accountId: me, kind: "employee" });
      const adultDependent = await createMember(tx, school, { kind: "dependent", accountId: dep });
      await linkDependent(tx, school, holder.id, adultDependent.id);

      expect(await deletionBlockerSql(exec, me)).toBeNull();
      expect(await confirmDeletionSql(exec, me, RIGHT)).toBe("expired"); // no code asked yet
      const to = await saveDeletionCodeSql(exec, me, RIGHT);
      expect(to.email).toMatch(/@acc\.test$/);
      for (let i = 0; i < 4; i++) expect(await confirmDeletionSql(exec, me, hex64())).toBe("wrong");
      expect(await confirmDeletionSql(exec, me, hex64())).toBe("expired");
      expect(await confirmDeletionSql(exec, me, RIGHT)).toBe("expired"); // the code is gone after 5 misses

      await saveDeletionCodeSql(exec, me, RIGHT);
      await tx`update app.account_deletion_codes set expires_at = now() - interval '1 second' where account_id = ${me}`;
      expect(await confirmDeletionSql(exec, me, RIGHT)).toBe("expired");

      await saveDeletionCodeSql(exec, me, RIGHT);
      const outcome = await confirmDeletionSql(exec, me, RIGHT);
      expect(outcome).toEqual({ erased: 3, photoPaths: [], accountIds: [dep] });
      expect(await tx`select 1 from app.members where id in (${holder.id}, ${second.id}, ${adultDependent.id})`).toHaveLength(0);
      expect(await tx`select 1 from app.account_deletion_codes where account_id = ${me}`).toHaveLength(0);
      const tombs = await tx`select reason::text as reason from app.member_erasures where member_code in (${holder.member_code}, ${second.member_code}, ${adultDependent.member_code})`;
      expect(tombs.map((t) => t.reason)).toEqual(["account_deletion", "account_deletion", "account_deletion"]);
      const [audit] = await tx`select after from app.audit_logs where action = 'account.erase' and entity_id = ${me}`;
      expect(audit!.after).toEqual({ reason: "account_deletion", cards: 3 });
    }));

  it("an adult dependent who is a live guardian of another student keeps the login (D134)", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const [me, dep] = [users[0]!, users[1]!];
      await createAccount(tx, me);
      await createAccount(tx, dep);
      const school = await createSchool(tx);
      const holder = await createMember(tx, school, { accountId: me });
      const adultDependent = await createMember(tx, school, { kind: "dependent", accountId: dep });
      await linkDependent(tx, school, holder.id, adultDependent.id);
      const child = await createMember(tx, school);
      await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
               values (${school}, ${child.id}, ${dep}, 'Responsável Teste', 'mother', 'active', now())`;
      await saveDeletionCodeSql(exec, me, RIGHT);
      expect(await confirmDeletionSql(exec, me, RIGHT)).toEqual({ erased: 2, photoPaths: [], accountIds: [] });
      expect(await tx`select 1 from app.guardianships where guardian_account_id = ${dep} and status = 'active'`).toHaveLength(1);
    }));

  it("refuses an account with an active role or with a card of someone under 18, also inside the erasure", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const [staff, kid] = [users[0]!, users[1]!];
      const school = await createSchool(tx);
      await createAccount(tx, staff);
      await assignRole(tx, staff, "school_staff", { schoolId: school });
      await createMember(tx, school, { accountId: staff });
      await createAccount(tx, kid);
      const minor = await createMember(tx, school, { accountId: kid });
      await tx`update app.members set birth_date = current_date - interval '15 years' where id = ${minor.id}`;

      expect(await deletionBlockerSql(exec, staff)).toBe("has_role");
      expect(await deletionBlockerSql(exec, kid)).toBe("minor");
      await saveDeletionCodeSql(exec, staff, RIGHT);
      await expectPgError(attempt(tx, (sp) => confirmDeletionSql(executorFor(sp), staff, RIGHT)), RAISED, /role/);
      await saveDeletionCodeSql(exec, kid, RIGHT);
      await expectPgError(attempt(tx, (sp) => confirmDeletionSql(executorFor(sp), kid, RIGHT)), RAISED, /minor/);
    }));

  it("erase_member with 'account_deletion' only erases a card of that same account", () =>
    withRollback(async (tx) => {
      const school = await createSchool(tx);
      await createAccount(tx, users[0]!);
      const someoneElse = await createMember(tx, school);
      await expectPgError(attempt(tx, (sp) => sp`select app_private.erase_member(${someoneElse.id}::uuid, 'account_deletion', ${users[0]!}::uuid, null)`), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => sp`select app_private.erase_member(${someoneElse.id}::uuid, 'account_deletion', null, null)`), RAISED, /names its account/);
    }));

  it("no session executes erase_own_account or reads the codes", () =>
    withRollback(async (tx) => {
      await createAccount(tx, users[0]!);
      await expectPgError(asUser(tx, users[0]!, (sp) => sp`select app_private.erase_own_account(${users[0]!}::uuid)`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, users[0]!, (sp) => sp`select * from app.account_deletion_codes`), PERMISSION_DENIED);
    }));
});
