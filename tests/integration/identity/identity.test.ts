import { createHash, randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindPendingClaim, recordConsents, savePendingClaim } from "@/modules/identity/infrastructure/identity-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { parseSessionContext } from "@/modules/identity/infrastructure/session-context-repo";
import { testUserIds } from "../support/auth-users";
import { PERMISSION_DENIED, UNIQUE_VIOLATION, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createPartner, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

/** Runs app SQL helpers (Drizzle `sql` templates) inside the harness's rolled-back transaction. */
const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

async function sessionContextOf(tx: Tx, accountId: string, sessionId: string) {
  const [row] = await asUser(tx, accountId, (s) => s`select app.my_session_context(${sessionId}::uuid) as context`);
  return parseSessionContext(row?.context ?? null);
}

const randomDigest = () => createHash("sha256").update(randomUUID()).digest("hex");

/** A live (or, with a negative interval, expired) code for the card; returns its digest. */
async function createActivation(tx: Tx, schoolId: string, memberId: string, expiresIn = "30 days"): Promise<string> {
  const digest = randomDigest();
  await tx`insert into app.activation_codes (member_id, school_id, code_digest, expires_at) values (${memberId}, ${schoolId}, ${digest}, now() + ${expiresIn}::interval)`;
  return digest;
}

async function createClaim(tx: Tx, accountId: string, memberId: string, schoolId: string, codeDigest: string) {
  await tx`insert into app_private.activation_claims (account_id, member_id, school_id, code_digest) values (${accountId}, ${memberId}, ${schoolId}, ${codeDigest})`;
}

describe("session context (guard's single round trip)", () => {
  it("returns account, live-session flag, active roles with scope names and cards", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      const school = await createSchool(tx);
      const partner = await createPartner(tx);
      await assignRole(tx, user, "school_staff", { schoolId: school });
      await assignRole(tx, user, "partner_owner", { partnerId: partner });
      await tx`update app.role_assignments set status = 'revoked' where account_id = ${user} and role = 'partner_owner'`;
      const card = await createMember(tx, school, { kind: "employee", accountId: user });

      const sessionId = randomUUID();
      const dead = await sessionContextOf(tx, user, sessionId);
      expect(dead?.sessionLive).toBe(false);
      expect(dead?.profiles.map((p) => (p.kind === "role" ? p.role : p.id))).toEqual(["school_staff", card.id]);
      expect(dead?.profiles[0]?.scopeName).toMatch(/^Escola /);

      await tx`insert into auth.sessions (id, user_id, created_at, updated_at) values (${sessionId}, ${user}, now(), now())`;
      expect((await sessionContextOf(tx, user, sessionId))?.sessionLive).toBe(true);
      // Revocation (suspension, "sign out everywhere") is a delete: the very next request sees it.
      await tx`delete from auth.sessions where id = ${sessionId}`;
      expect((await sessionContextOf(tx, user, sessionId))?.sessionLive).toBe(false);
    }));

  it("only ever describes the caller, and is null without an account row", () =>
    withRollback(async (tx) => {
      const [a, b] = users as [string, string];
      await createAccount(tx, a);
      expect(await sessionContextOf(tx, b, randomUUID())).toBeNull();
      expect((await sessionContextOf(tx, a, randomUUID()))?.account.id).toBe(a);
    }));
});

describe("activation binding (US2.3, V08)", () => {
  it("binds the member, consumes the code, drops the claim and audits — in the caller's transaction", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      const school = await createSchool(tx);
      const member = await createMember(tx, school);
      const digest = await createActivation(tx, school, member.id);
      await createClaim(tx, user, member.id, school, digest);
      await tx`select set_config('request.jwt.claim.sub', ${user}, true)`;

      expect(await bindPendingClaim(executorFor(tx), user)).toBe("bound");
      const [m] = await tx`select account_id, activated_at is not null as activated from app.members where id = ${member.id}`;
      expect(m).toEqual({ account_id: user, activated: true });
      const [code] = await tx`select used_at is not null as used from app.activation_codes where member_id = ${member.id}`;
      expect(code?.used).toBe(true);
      expect(await tx`select 1 from app_private.activation_claims where account_id = ${user}`).toHaveLength(0);
      const [audit] = await tx`select action, school_id from app.audit_logs where entity_id = ${member.id}`;
      expect(audit).toEqual({ action: "member.activate", school_id: school });
    }));

  it("refuses expired claims, used codes and members already linked", () =>
    withRollback(async (tx) => {
      const [user, other] = users as [string, string];
      await createAccount(tx, user);
      await createAccount(tx, other);
      const school = await createSchool(tx);
      const expired = await createMember(tx, school);
      await createClaim(tx, user, expired.id, school, await createActivation(tx, school, expired.id, "-1 day"));
      expect(await bindPendingClaim(executorFor(tx), user)).toBe("expired");

      const taken = await createMember(tx, school, { accountId: other });
      await createClaim(tx, user, taken.id, school, await createActivation(tx, school, taken.id));
      expect(await bindPendingClaim(executorFor(tx), user)).toBe("expired");
      const [m] = await tx`select account_id from app.members where id = ${taken.id}`;
      expect(m?.account_id).toBe(other);
      expect(await bindPendingClaim(executorFor(tx), user)).toBe("none");
    }));

  it("a code replaced after the claim started cancels the claim and leaves the new code unused", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      const school = await createSchool(tx);
      const member = await createMember(tx, school);
      const oldCode = await createActivation(tx, school, member.id);
      await createClaim(tx, user, member.id, school, oldCode);
      const newCode = randomDigest();
      await tx`update app.activation_codes set code_digest = ${newCode} where member_id = ${member.id}`;
      await tx`select set_config('request.jwt.claim.sub', ${user}, true)`;

      expect(await bindPendingClaim(executorFor(tx), user)).toBe("expired");
      const [m] = await tx`select account_id from app.members where id = ${member.id}`;
      expect(m?.account_id).toBeNull();
      const [code] = await tx`select code_digest, used_at from app.activation_codes where member_id = ${member.id}`;
      expect(code).toEqual({ code_digest: newCode, used_at: null });
      expect(await tx`select 1 from app_private.activation_claims where account_id = ${user}`).toHaveLength(0);
    }));

  it("keeps claims and codes out of reach of every session", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      await expectPgError(asUser(tx, user, (s) => s`select * from app_private.activation_claims`), PERMISSION_DENIED);
    }));

  it("never replaces a live claim for another member; refreshes the same member or an expired claim (AUTHZ-9)", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      const school = await createSchool(tx);
      const first = await createMember(tx, school);
      const other = await createMember(tx, school);
      const firstCode = await createActivation(tx, school, first.id);
      const otherCode = await createActivation(tx, school, other.id);
      const save = (memberId: string, codeDigest: string) => savePendingClaim(executorFor(tx), user, { memberId, schoolId: school, fullName: "x", codeDigest });
      const claim = async () => (await tx`select member_id, code_digest from app_private.activation_claims where account_id = ${user}`)[0];

      expect(await save(first.id, firstCode)).toBe("saved");
      expect(await save(other.id, otherCode)).toBe("kept_other");
      expect(await claim()).toEqual({ member_id: first.id, code_digest: firstCode });

      const fresher = randomDigest();
      expect(await save(first.id, fresher)).toBe("saved");
      expect(await claim()).toEqual({ member_id: first.id, code_digest: fresher });

      await tx`update app_private.activation_claims set expires_at = now() - interval '1 minute' where account_id = ${user}`;
      expect(await save(other.id, otherCode)).toBe("saved");
      expect(await claim()).toEqual({ member_id: other.id, code_digest: otherCode });
    }));
});

describe("consents (US2.2, D42)", () => {
  it("registers the document hash once and stores one consent per document", () =>
    withRollback(async (tx) => {
      const [user] = users as [string];
      await createAccount(tx, user);
      await tx`select set_config('request.jwt.claim.sub', ${user}, true)`;
      const input = { accountId: user, email: "Maria@Escola.com", ip: "203.0.113.7", userAgent: "vitest" };
      await recordConsents(executorFor(tx), input);
      await recordConsents(executorFor(tx), input);
      const rows = await tx`select doc_type, host(ip) as ip, length(subject_digest) as len from app.consents where account_id = ${user} order by doc_type::text`;
      expect(rows).toEqual([
        { doc_type: "termos_uso", ip: "203.0.113.7", len: 64 },
        { doc_type: "privacidade", ip: "203.0.113.7", len: 64 },
      ].sort((a, b) => a.doc_type.localeCompare(b.doc_type)));
    }));
});

describe("canonical e-mail (D114)", () => {
  it("canonical_email follows the Gmail rule and leaves other domains exact", () =>
    withRollback(async (tx) => {
      const [row] = await tx<{ a: string; b: string; c: string; d: string }[]>`select
        app_private.canonical_email(' A.B+x@GoogleMail.com ') as a, app_private.canonical_email('a.b+x@escola.com.br') as b,
        app_private.canonical_email('Maria@Escola.com') as c, app_private.canonical_email('+t@gmail.com') as d`;
      expect(row).toEqual({ a: "ab@gmail.com", b: "a.b+x@escola.com.br", c: "maria@escola.com", d: "+t@gmail.com" });
    }));

  it("finds the account of a.b+x@gmail.com by ab@googlemail.com", () =>
    withRollback(async (tx) => {
      const id = users[0]!;
      await tx`insert into app.accounts (id, full_name, email, status) values (${id}, 'Pessoa Gmail', 'a.b+x@gmail.com', 'active')`;
      const rows = await tx`select id, email::text as email from app.accounts where email_canonical = app_private.canonical_email('ab@googlemail.com'::text)`;
      expect(rows).toEqual([{ id, email: "a.b+x@gmail.com" }]);
    }));

  it("refuses a second account with the same canonical e-mail (23505) but allows distinct non-Gmail variants", () =>
    withRollback(async (tx) => {
      const [first, second] = users as [string, string];
      await tx`insert into app.accounts (id, full_name, email, status) values (${first}, 'Um', 'pedagogico.x@gmail.com', 'active')`;
      await expectPgError(
        attempt(tx, (sp) => sp`insert into app.accounts (id, full_name, email, status) values (${second}, 'Dois', 'PedagogicoX+t@googlemail.com', 'active')`),
        UNIQUE_VIOLATION,
      );
      await tx`insert into app.accounts (id, full_name, email, status) values (${second}, 'Dois', 'a.b@escola.com', 'active')`;
      await expectPgError(attempt(tx, (sp) => sp`update app.accounts set email = 'pedagogicox@gmail.com' where id = ${second}`), UNIQUE_VIOLATION);
    }));
});

describe("app_private.apply_email_change (D115)", () => {
  const apply = async (tx: Tx, id: string, email: string) => {
    const [row] = await tx<{ outcome: string }[]>`select app_private.apply_email_change(${id}::uuid, ${email}::text) as outcome`;
    return row?.outcome;
  };

  it("changes the account and the member card e-mail, stamps the date and audits with masked addresses", () =>
    withRollback(async (tx) => {
      const id = users[0]!;
      const schoolId = await createSchool(tx);
      await tx`insert into app.accounts (id, full_name, email, status) values (${id}, 'Pessoa Troca', 'maria@escola.com', 'active')`;
      const member = await createMember(tx, schoolId, { accountId: id });
      await tx`update app.members set email = 'maria@escola.com' where id = ${member.id}`;

      expect(await apply(tx, id, "Novo@Escola.com")).toBe("ok");

      const [account] = await tx<{ email: string; changed: boolean }[]>`select email::text as email, email_changed_at is not null as changed from app.accounts where id = ${id}`;
      expect(account).toEqual({ email: "Novo@Escola.com", changed: true });
      const [card] = await tx<{ email: string }[]>`select email::text as email from app.members where id = ${member.id}`;
      expect(card?.email).toBe("Novo@Escola.com");
      const [audit] = await tx<{ before: unknown; after: unknown }[]>`select before, after from app.audit_logs where action = 'account.email_change' and entity_id = ${id}`;
      expect(audit).toEqual({ before: { email: "ma***@escola.com" }, after: { email: "No***@Escola.com" } });
    }));

  it("refuses a second change inside 30 days and allows it after", () =>
    withRollback(async (tx) => {
      const id = users[0]!;
      await tx`insert into app.accounts (id, full_name, email, status) values (${id}, 'Pessoa Troca', 'a@escola.com', 'active')`;
      expect(await apply(tx, id, "b@escola.com")).toBe("ok");
      expect(await apply(tx, id, "c@escola.com")).toBe("too_soon");
      await tx`update app.accounts set email_changed_at = now() - interval '31 days' where id = ${id}`;
      expect(await apply(tx, id, "c@escola.com")).toBe("ok");
    }));

  it("refuses an address another account holds, by canonical e-mail", () =>
    withRollback(async (tx) => {
      const [first, second] = users as [string, string];
      await tx`insert into app.accounts (id, full_name, email, status) values (${first}, 'Um', 'pedagogico.x@gmail.com', 'active')`;
      await tx`insert into app.accounts (id, full_name, email, status) values (${second}, 'Dois', 'dois@escola.com', 'active')`;
      expect(await apply(tx, second, "PedagogicoX+t@googlemail.com")).toBe("taken");
      const [row] = await tx<{ email: string; changed: boolean }[]>`select email::text as email, email_changed_at is not null as changed from app.accounts where id = ${second}`;
      expect(row).toEqual({ email: "dois@escola.com", changed: false });
    }));

  it("answers 'same' for the current address or a Gmail variant of it, and changes nothing", () =>
    withRollback(async (tx) => {
      const id = users[0]!;
      await tx`insert into app.accounts (id, full_name, email, status) values (${id}, 'Pessoa Gmail', 'a.b@gmail.com', 'active')`;
      expect(await apply(tx, id, "A.B@gmail.com")).toBe("same");
      expect(await apply(tx, id, "ab+x@googlemail.com")).toBe("same");
      const [row] = await tx<{ changed: boolean }[]>`select email_changed_at is not null as changed from app.accounts where id = ${id}`;
      expect(row?.changed).toBe(false);
    }));

  it("is not executable by sessions", () =>
    withRollback(async (tx) => {
      const [row] = await tx<{ authd: boolean }[]>`select has_function_privilege('authenticated', 'app_private.apply_email_change(uuid, text)', 'execute') as authd`;
      expect(row?.authd).toBe(false);
    }));
});
