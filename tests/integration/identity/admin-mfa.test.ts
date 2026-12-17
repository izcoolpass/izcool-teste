import { afterAll, describe, expect, it } from "vitest";
import { consumeCodeSql, replaceCodesSql, revokeCodesSql, unusedCodeCountSql } from "@/modules/mfa/infrastructure/mfa-sql";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { executorFor } from "../support/counter";
import { createAccount } from "../support/fixtures";

/**
 * D120 — the recovery codes table. Sessions have no access; the privileged queries (the same SQL the
 * store runs) keep digests only, spend a code once, and revoke what is left. Every test rolls back.
 */
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const hex = (seed: string) => seed.repeat(64).slice(0, 64);

/** The store's own SQL, run on the rolled-back harness transaction. */
const codes = {
  replace: (tx: Tx, id: string, digests: string[]) => replaceCodesSql(executorFor(tx), id, digests, "account.mfa_enabled"),
  unused: (tx: Tx, id: string) => unusedCodeCountSql(executorFor(tx), id),
  consume: (tx: Tx, id: string, digest: string) => consumeCodeSql(executorFor(tx), id, digest),
  revoke: (tx: Tx, id: string, keep: string | null = null) => revokeCodesSql(executorFor(tx), id, keep),
};

async function adminAccount(tx: Tx) {
  const [id] = (await testUserIds()) as [string];
  await createAccount(tx, id);
  return id;
}

describe("app.mfa_recovery_codes (D120)", () => {
  it("stores the digests and counts the unused ones", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a"), hex("b"), hex("c")]);
      expect(await codes.unused(tx, id)).toBe(3);
      const rows = await tx`select code_digest, used_at from app.mfa_recovery_codes where account_id = ${id}`;
      expect(rows.map((r) => r.code_digest).sort()).toEqual([hex("a"), hex("b"), hex("c")]);
    }));

  it("enabling and new codes turn mfa_required on (D154: every later sign-in asks for the code)", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      const flag = async () => (await tx<{ mfa_required: boolean }[]>`select mfa_required from app.accounts where id = ${id}`)[0]!.mfa_required;
      expect(await flag()).toBe(false);
      await codes.replace(tx, id, [hex("a")]);
      expect(await flag()).toBe(true);
      await tx`update app.accounts set mfa_required = false where id = ${id}`;
      // An enabling whose database step failed: new codes repair the flag.
      await replaceCodesSql(executorFor(tx), id, [hex("b")], "account.mfa_codes_regenerated");
      expect(await flag()).toBe(true);
    }));

  it("a code is single use: the second spend finds nothing", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a"), hex("b")]);
      expect(await codes.consume(tx, id, hex("a"))).toBe(true);
      expect(await codes.consume(tx, id, hex("a"))).toBe(false);
      expect(await codes.consume(tx, id, hex("f"))).toBe(false);
      expect(await codes.unused(tx, id)).toBe(1);
    }));

  it("a code of one account never works for another", () =>
    withRollback(async (tx) => {
      const [a, b] = (await testUserIds()) as [string, string];
      await createAccount(tx, a);
      await createAccount(tx, b);
      await codes.replace(tx, a, [hex("a")]);
      expect(await codes.consume(tx, b, hex("a"))).toBe(false);
      expect(await codes.unused(tx, a)).toBe(1);
    }));

  it("revoking marks every remaining code as used and writes the audit row", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a"), hex("b"), hex("c")]);
      await codes.consume(tx, id, hex("a"));
      await codes.revoke(tx, id);
      expect(await codes.unused(tx, id)).toBe(0);
      const [audit] = await tx`select after from app.audit_logs where action = 'account.mfa_recovered' and entity_id = ${id}`;
      expect(audit?.after).toMatchObject({ revokedCodes: 2 });
      const [mail] = await tx`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'mfa_changed' order by id desc limit 1`;
      expect(mail?.payload).toMatchObject({ kind: "mfa_changed", data: { what: "recovered" } });
    }));

  it("spending a code writes its own audit row (the id only, never the digest)", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a")]);
      await codes.consume(tx, id, hex("a"));
      const [audit] = await tx`select after from app.audit_logs where action = 'account.mfa_recovery_code_used' and entity_id = ${id}`;
      expect(audit?.after).toHaveProperty("codeId");
      expect(JSON.stringify(audit?.after)).not.toContain(hex("a"));
    }));

  it("enabling queues the notice mail", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a")]);
      const [mail] = await tx`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'mfa_changed' order by id desc limit 1`;
      expect(mail?.payload).toMatchObject({ data: { what: "enabled" } });
    }));

  it("a recovery ends the other sessions of the account and keeps the current one", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      const [keep, other] = [crypto.randomUUID(), crypto.randomUUID()];
      await tx`insert into auth.sessions (id, user_id) values (${keep}, ${id}), (${other}, ${id})`;
      await codes.replace(tx, id, [hex("a")]);
      await codes.revoke(tx, id, keep);
      const left = await tx`select id from auth.sessions where user_id = ${id}`;
      expect(left.map((r) => r.id)).toEqual([keep]);
    }));

  it("replacing the codes drops the old ones", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a"), hex("b")]);
      await codes.replace(tx, id, [hex("c")]);
      expect(await codes.consume(tx, id, hex("a"))).toBe(false);
      expect(await codes.unused(tx, id)).toBe(1);
    }));

  it("keeps the table shaped: 64 hex characters, unique per account", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.mfa_recovery_codes (account_id, code_digest) values (${id}, 'ABCD-2345')`), CHECK_VIOLATION);
      await tx`insert into app.mfa_recovery_codes (account_id, code_digest) values (${id}, ${hex("a")})`;
      await expectPgError(attempt(tx, (sp) => sp`insert into app.mfa_recovery_codes (account_id, code_digest) values (${id}, ${hex("a")})`), UNIQUE_VIOLATION);
    }));

  it("is gone with its account (cascade) and invisible to sessions", () =>
    withRollback(async (tx) => {
      const id = await adminAccount(tx);
      await codes.replace(tx, id, [hex("a")]);
      await expectPgError(attempt(tx, (sp) => asUser(sp, id, (inner) => inner`select 1 from app.mfa_recovery_codes`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, id, (inner) => inner`insert into app.mfa_recovery_codes (account_id, code_digest) values (${id}, ${hex("e")})`)), PERMISSION_DENIED);
      await tx`delete from app.accounts where id = ${id}`;
      expect(await codes.unused(tx, id)).toBe(0);
    }));
});
