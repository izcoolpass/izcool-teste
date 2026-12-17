import { createHash, randomBytes } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountDetailSql, emailTakenSql, partnerIdsSql, recentLoginIpsSql, listAccountsSql, searchAccountsSql, targetSql } from "@/modules/support/infrastructure/support-queries";
import { changeEmailSql, resendInviteSql, setStatusSql, signOutEverywhereSql, unlockAttemptsSql } from "@/modules/support/infrastructure/support-commands";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { attempt, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createPartner, createSchool } from "../support/fixtures";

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

const REASON = "Pessoa perdeu o acesso ao e-mail, confirmado por WhatsApp.";
const tag = () => randomBytes(3).toString("hex");

/** The admin is the transaction jwt sub, exactly as withSystemTransaction sets it. */
async function actAs(tx: Tx, accountId: string) {
  await tx`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
}

/** The in-function guard needs an ACTIVE super admin as the transaction actor (users[11] keeps clear of the other tests). */
async function actAsSuperAdmin(tx: Tx): Promise<string> {
  const admin = users[11]!;
  await createAccount(tx, admin);
  await assignRole(tx, admin, "super_admin");
  await actAs(tx, admin);
  return admin;
}

async function outboxNotices(tx: Tx, to: string, kind: string) {
  return tx<{ payload: { kind: string; to: string; data: Record<string, string> } }[]>`
    select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = ${kind} and payload->>'to' = ${to}`;
}

async function addSession(tx: Tx, userId: string) {
  await tx`insert into auth.sessions (id, user_id) values (gen_random_uuid(), ${userId})`;
}

async function sessionCount(tx: Tx, userId: string) {
  const [row] = await tx<{ n: number }[]>`select count(*)::int as n from auth.sessions where user_id = ${userId}`;
  return row!.n;
}

async function setEmail(tx: Tx, id: string, email: string) {
  await tx`update app.accounts set email = ${email} where id = ${id}`;
}

describe("app_private.support_change_email (D116)", () => {
  it("changes the e-mail, audits with masked addresses and the reason, ends sessions, queues the notice to the OLD address", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target);
      await setEmail(tx, target, `maria-${tag()}@old.test`);
      const [before] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${target}`;
      await addSession(tx, target);
      await actAs(tx, admin);

      expect(await changeEmailSql(executorFor(tx), target, "Maria.Nova@new.test", REASON)).toBe("ok");

      const [after] = await tx<{ email: string; changed: boolean }[]>`select email::text as email, email_changed_at is not null as changed from app.accounts where id = ${target}`;
      expect(after!.email).toBe("Maria.Nova@new.test");
      expect(after!.changed).toBe(false); // does not use the person's 30-day allowance
      expect(await sessionCount(tx, target)).toBe(0);

      const [audit] = await tx<{ action: string; actor: string; before: { email: string }; after: { email: string }; justification: string }[]>`
        select action, actor_account_id::text as actor, before, after, justification from app.audit_logs
         where entity = 'account' and entity_id = ${target} and action = 'support.email_change'`;
      expect(audit).toMatchObject({ action: "support.email_change", actor: admin, justification: REASON });
      expect(audit!.before.email).toMatch(/^ma\*\*\*@old\.test$/);
      expect(audit!.after.email).toBe("Ma***@new.test");

      const [notice] = await tx<{ payload: { kind: string; to: string; data: { newEmailMasked: string } } }[]>`
        select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'support_email_changed' and payload->>'to' = ${before!.email}`;
      expect(notice!.payload.data.newEmailMasked).toBe("Ma***@new.test");
    }));

  it("moves the card e-mail only where it was the login address", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      await actAsSuperAdmin(tx);
      await setEmail(tx, target, `login-${tag()}@old.test`);
      const [row] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${target}`;
      const school = await createSchool(tx);
      const same = await createMember(tx, school, { accountId: target });
      const other = await createMember(tx, await createSchool(tx), { accountId: target });
      await tx`update app.members set email = ${row!.email} where id = ${same.id}`;
      await tx`update app.members set email = 'contato@pai.test' where id = ${other.id}`;

      expect(await changeEmailSql(executorFor(tx), target, `novo-${tag()}@new.test`, REASON)).toBe("ok");
      const cards = await tx<{ id: string; email: string }[]>`select id, email::text as email from app.members where account_id = ${target}`;
      expect(cards.find((c) => c.id === same.id)!.email).toMatch(/@new\.test$/);
      expect(cards.find((c) => c.id === other.id)!.email).toBe("contato@pai.test");
    }));

  it("answers same for the same inbox (Gmail dots and tag) and changes nothing", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      const local = `pessoa${tag()}`;
      await setEmail(tx, target, `${local}@gmail.com`);
      await addSession(tx, target);
      await actAsSuperAdmin(tx);
      expect(await changeEmailSql(executorFor(tx), target, `${local.slice(0, 3)}.${local.slice(3)}+x@googlemail.com`, REASON)).toBe("same");
      expect(await sessionCount(tx, target)).toBe(1);
    }));

  it("answers taken when another account has the canonical address", () =>
    withRollback(async (tx) => {
      const [first, second] = users as [string, string];
      await createAccount(tx, first);
      await createAccount(tx, second);
      const local = `dona${tag()}`;
      await setEmail(tx, second, `${local}@gmail.com`);
      await actAsSuperAdmin(tx);
      expect(await emailTakenSql(executorFor(tx), `${local.slice(0, 2)}.${local.slice(2)}@gmail.com`, first)).toBe(true);
      expect(await changeEmailSql(executorFor(tx), first, `${local.slice(0, 2)}.${local.slice(2)}@gmail.com`, REASON)).toBe("taken");
      expect(await emailTakenSql(executorFor(tx), `${local}@gmail.com`, second)).toBe(false);
    }));

  it("answers not_found for an unknown account", () =>
    withRollback(async (tx) => {
      await actAsSuperAdmin(tx);
      expect(await changeEmailSql(executorFor(tx), "99999999-9999-4999-8999-999999999999", "x@new.test", REASON)).toBe("not_found");
    }));

  it("refuses a caller that is not an active super admin (in-function guard)", () =>
    withRollback(async (tx) => {
      const [first, target, schoolAdmin] = users as [string, string, string];
      await createAccount(tx, first);
      await createAccount(tx, target);
      await createAccount(tx, schoolAdmin);
      await assignRole(tx, schoolAdmin, "school_admin", { schoolId: await createSchool(tx) });
      const call = (actor: string) =>
        attempt(tx, async (sp) => {
          await actAs(sp, actor);
          return changeEmailSql(executorFor(sp), target, `x-${tag()}@new.test`, REASON);
        });
      await expect(call(first)).rejects.toThrow(/not an active super admin/); // no role
      await expect(call(schoolAdmin)).rejects.toThrow(/not an active super admin/); // another role
      await expect(call("00000000-0000-4000-8000-000000000000")).rejects.toThrow(/not an active super admin/); // unknown actor
      await expect(call("")).rejects.toThrow(/not an active super admin/); // no actor
    }));

  it("drops a pending self-service e-mail change when the Auth columns exist", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      await actAsSuperAdmin(tx);
      const columns = await tx<{ column_name: string }[]>`
        select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users'
           and column_name in ('email_change', 'email_change_token_new', 'email_change_confirm_status')`;
      if (columns.length < 3) return; // an Auth version without them: the function skips the cleanup too
      await tx`update auth.users set email_change = 'pendente@new.test', email_change_token_new = 'token-pendente', email_change_confirm_status = 1 where id = ${target}`;
      expect(await changeEmailSql(executorFor(tx), target, `novo-${tag()}@new.test`, REASON)).toBe("ok");
      const [row] = await tx<{ email_change: string; token: string; status: number }[]>`
        select email_change, email_change_token_new as token, email_change_confirm_status as status from auth.users where id = ${target}`;
      expect(row).toEqual({ email_change: "", token: "", status: 0 });
    }));

  it("refuses a super admin target and a short reason (internal guards)", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target);
      await actAs(tx, admin);
      await expect(attempt(tx, (sp) => changeEmailSql(executorFor(sp), admin, `x-${tag()}@new.test`, REASON))).rejects.toThrow(/super admin accounts/);
      await expect(attempt(tx, (sp) => changeEmailSql(executorFor(sp), target, `x-${tag()}@new.test`, "curto"))).rejects.toThrow(/reason/);
    }));
});

describe("app_private.support_set_status (D117)", () => {
  it("suspends: status, sessions deleted, audit with the reason; then reactivates", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target);
      await addSession(tx, target);
      await actAs(tx, admin);

      expect(await setStatusSql(executorFor(tx), target, "suspended", REASON)).toBe("ok");
      expect((await tx<{ status: string }[]>`select status::text as status from app.accounts where id = ${target}`)[0]!.status).toBe("suspended");
      expect(await sessionCount(tx, target)).toBe(0);
      expect(await setStatusSql(executorFor(tx), target, "suspended", REASON)).toBe("same");
      expect(await setStatusSql(executorFor(tx), target, "active", REASON)).toBe("ok");

      const actions = await tx<{ action: string; justification: string }[]>`
        select action, justification from app.audit_logs where entity_id = ${target} and action in ('support.suspend', 'support.reactivate') order by seq`;
      expect(actions.map((a) => a.action)).toEqual(["support.suspend", "support.reactivate"]);
      expect(actions[0]!.justification).toBe(REASON);
    }));

  it("queues a notice to the account's current address for a suspension and for a reactivation", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      await actAsSuperAdmin(tx);
      const [row] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${target}`;

      expect(await setStatusSql(executorFor(tx), target, "suspended", REASON)).toBe("ok");
      expect(await outboxNotices(tx, row!.email, "support_account_suspended")).toHaveLength(1);
      expect(await outboxNotices(tx, row!.email, "support_account_reactivated")).toHaveLength(0);
      expect(await setStatusSql(executorFor(tx), target, "active", REASON)).toBe("ok");
      expect(await outboxNotices(tx, row!.email, "support_account_reactivated")).toHaveLength(1);
      // A refusal queues nothing.
      expect(await setStatusSql(executorFor(tx), target, "active", REASON)).toBe("same");
      expect(await outboxNotices(tx, row!.email, "support_account_reactivated")).toHaveLength(1);
    }));

  it("refuses self-suspension and invited accounts; suspending another super admin takes the advisory-lock path", () =>
    withRollback(async (tx) => {
      const [admin, target, peer] = users as [string, string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target, "invited");
      await createAccount(tx, peer);
      await assignRole(tx, peer, "super_admin");
      await actAs(tx, admin);

      expect(await setStatusSql(executorFor(tx), admin, "suspended", REASON)).toBe("self");
      expect(await setStatusSql(executorFor(tx), target, "suspended", REASON)).toBe("invited");
      expect(await setStatusSql(executorFor(tx), "99999999-9999-4999-8999-999999999999", "suspended", REASON)).toBe("not_found");
      // The actor is an active super admin, so another one is always left: a suspension is allowed.
      // ('last_super_admin' is only reachable by a race, which the advisory lock serialises.)
      expect(await setStatusSql(executorFor(tx), peer, "suspended", REASON)).toBe("ok");
    }));

  it("refuses callers that are not an active super admin, including an admin who was just suspended", () =>
    withRollback(async (tx) => {
      const [admin, target, peer] = users as [string, string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target);
      await createAccount(tx, peer);
      await assignRole(tx, peer, "super_admin");
      const call = (actor: string, victim: string) =>
        attempt(tx, async (sp) => {
          await actAs(sp, actor);
          return setStatusSql(executorFor(sp), victim, "suspended", REASON);
        });
      await expect(call(target, peer)).rejects.toThrow(/not an active super admin/);
      await expect(call("00000000-0000-4000-8000-000000000000", target)).rejects.toThrow(/not an active super admin/);
      expect(await call(admin, peer)).toBe("ok");
      await expect(call(peer, admin)).rejects.toThrow(/not an active super admin/);
    }));
});

describe("support statement writers", () => {
  it("signOutEverywhere counts and deletes the sessions and audits", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await createAccount(tx, target);
      await addSession(tx, target);
      await addSession(tx, target);
      await actAs(tx, admin);
      const [row] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${target}`;
      expect(await signOutEverywhereSql(executorFor(tx), target, REASON)).toEqual({ sessions: 2 });
      expect(await sessionCount(tx, target)).toBe(0);
      expect(await outboxNotices(tx, row!.email, "support_signed_out")).toHaveLength(1);
      const [audit] = await tx<{ n: number }[]>`select count(*)::int as n from app.audit_logs where entity_id = ${target} and action = 'support.sign_out' and justification = ${REASON}`;
      expect(audit!.n).toBe(1);
    }));

  it("resendInvite retires the pending invite and queues one new, only for invited accounts", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await createAccount(tx, target, "invited");
      await actAs(tx, admin);
      await tx`insert into app.outbox (topic, payload) values ('auth.invite', ${JSON.stringify({ account_id: target })}::text::jsonb)`;
      expect(await resendInviteSql(executorFor(tx), target, REASON)).toBe("queued");
      const rows = await tx<{ status: string }[]>`select status::text as status from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${target} order by id`;
      expect(rows.map((r) => r.status)).toEqual(["failed", "pending"]);
      await tx`update app.accounts set status = 'active' where id = ${target}`;
      expect(await resendInviteSql(executorFor(tx), target, REASON)).toBe("not_invited");
    }));

  it("unlockAttempts deletes exactly the given buckets and resets the store attendants", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await createAccount(tx, target);
      await actAs(tx, admin);
      const digest = (s: string) => createHash("sha256").update(s).digest("hex");
      const mine = `login.account|${digest(`mine${tag()}`)}`.split("|") as [string, string];
      const theirs = ["login.account", digest(`theirs${tag()}`)] as const;
      for (const [bucket, key] of [mine, theirs]) {
        await tx`insert into app.rate_limit_hits (bucket, key_digest, window_start, hits) values (${bucket}, ${key}, now(), 9)`;
      }
      const partner = await createPartner(tx);
      const [staff] = await tx<{ id: string }[]>`
        insert into app.partner_staff (partner_id, display_name, pin_digest, failed_attempts, locked_until)
        values (${partner}, ${`Atendente ${tag()}`}, ${digest("pin")}, 5, now() + interval '1 hour') returning id`;

      const report = await unlockAttemptsSql(executorFor(tx), target, [{ bucket: mine[0], keyDigest: mine[1] }], [partner], REASON);
      expect(report).toEqual({ limitRows: 1, attendantsReset: 1 });
      const left = await tx<{ key_digest: string }[]>`select key_digest from app.rate_limit_hits where key_digest in (${mine[1]}, ${theirs[1]})`;
      expect(left.map((r) => r.key_digest)).toEqual([theirs[1]]);
      const [row] = await tx<{ failed_attempts: number; locked: boolean }[]>`select failed_attempts, locked_until is not null as locked from app.partner_staff where id = ${staff!.id}`;
      expect(row).toEqual({ failed_attempts: 0, locked: false });
      expect(await unlockAttemptsSql(executorFor(tx), target, [], [], REASON)).toEqual({ limitRows: 0, attendantsReset: 0 });
    }));
});

describe("support search and detail queries", () => {
  it("finds by canonical e-mail, e-mail prefix, name (wildcards escaped), CPF digest and member code", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      const local = `busca${tag()}`;
      await tx`update app.accounts set email = ${`${local}@gmail.com`}, full_name = ${`Ana 100% Teste ${local}`} where id = ${target}`;
      const school = await createSchool(tx);
      const cpfDigest = createHash("sha256").update(local).digest("hex");
      const member = await createMember(tx, school, { accountId: target, cpfDigest });
      const ex = executorFor(tx);

      const byCanonical = await searchAccountsSql(ex, { kind: "email", value: `${local.slice(0, 3)}.${local.slice(3)}+x@googlemail.com` });
      expect(byCanonical.map((a) => a.id)).toContain(target);
      expect((await searchAccountsSql(ex, { kind: "email", value: local.slice(0, 8) })).map((a) => a.id)).toContain(target);
      expect((await searchAccountsSql(ex, { kind: "name", value: `100% Teste ${local}` })).map((a) => a.id)).toEqual([target]);
      expect(await searchAccountsSql(ex, { kind: "name", value: `%${local}_` })).toEqual([]);
      expect((await searchAccountsSql(ex, { kind: "cpf", digest: cpfDigest })).map((a) => a.id)).toEqual([target]);
      const [hit] = await searchAccountsSql(ex, { kind: "code", code: member.member_code as never });
      expect(hit).toMatchObject({ id: target, status: "active", memberCount: 1 });
      expect(JSON.stringify(hit)).not.toContain(cpfDigest);
    }));

  it("caps a search at 30 rows", () =>
    withRollback(async (tx) => {
      expect((await searchAccountsSql(executorFor(tx), { kind: "name", value: "a" })).length).toBeLessThanOrEqual(30);
    }));

  it("lists newest first with a stable page, a total, a clamped page and an optional filter", () =>
    withRollback(async (tx) => {
      const [, target] = users as [string, string];
      await createAccount(tx, target);
      const local = `lista${tag()}`;
      await tx`update app.accounts set full_name = ${`Zeca ${local}`}, created_at = now() + interval '1 day' where id = ${target}`;
      const ex = executorFor(tx);

      const first = await listAccountsSql(ex, null, 1);
      expect(first.rows[0]?.id).toBe(target);
      expect(first.rows.length).toBeLessThanOrEqual(25);
      expect(first.total).toBeGreaterThanOrEqual(1);
      const times = first.rows.map((r) => Date.parse(r.createdAt));
      expect(times).toEqual([...times].sort((a, b) => b - a));
      const past = await listAccountsSql(ex, null, 99_999);
      expect(past.page).toBe(past.pageCount);
      const filtered = await listAccountsSql(ex, { kind: "name", value: local }, 1);
      expect(filtered.rows.map((r) => r.id)).toEqual([target]);
      expect(filtered).toMatchObject({ total: 1, page: 1, pageCount: 1 });
    }));

  it("detail returns roles with scope names, cards, sessions, events and audit; null when missing", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await createAccount(tx, target);
      const school = await createSchool(tx);
      await assignRole(tx, target, "school_staff", { schoolId: school });
      await createMember(tx, school, { accountId: target });
      await addSession(tx, target);
      await actAs(tx, admin);
      await signOutEverywhereSql(executorFor(tx), target, REASON);
      await addSession(tx, target);

      const detail = await accountDetailSql(executorFor(tx), target);
      expect(detail).toMatchObject({ id: target, isSuperAdmin: false, activeSessions: 1 });
      expect(detail!.roles).toEqual([expect.objectContaining({ role: "school_staff", status: "active", scopeName: expect.stringMatching(/^Escola /) })]);
      expect(detail!.cards).toHaveLength(1);
      expect(detail!.auditEntries.map((a) => a.action)).toContain("support.sign_out");
      expect(await accountDetailSql(executorFor(tx), "99999999-9999-4999-8999-999999999999")).toBeNull();
    }));

  it("target, partner scope and recent login IPs", () =>
    withRollback(async (tx) => {
      const [admin, target] = users as [string, string];
      await createAccount(tx, admin);
      await assignRole(tx, admin, "super_admin");
      await createAccount(tx, target);
      const partner = await createPartner(tx);
      await assignRole(tx, target, "partner_owner", { partnerId: partner });
      const ex = executorFor(tx);
      expect(await targetSql(ex, admin)).toMatchObject({ id: admin, isSuperAdmin: true });
      expect((await targetSql(ex, target))!.isSuperAdmin).toBe(false);
      expect(await partnerIdsSql(ex, target)).toEqual([partner]);

      const subject = tag() + tag();
      await tx`select app_private.log_security_event('auth.login_failed', 'info'::app.security_severity, 401::smallint, ${createHash("sha256").update(subject).digest("hex")},
        null::uuid, null::uuid, null::uuid, '198.51.100.7'::inet, null, null, '/login', ${`conta ${subject}`}, null, '{}'::jsonb)`;
      expect(await recentLoginIpsSql(ex, subject)).toEqual(["198.51.100.7"]);
      expect(await recentLoginIpsSql(ex, "ffffffffffff")).toEqual([]);
    }));
});

describe("daily maintenance and notices", () => {
  it("deletes failed and dead email.notice rows older than 30 days, and nothing else", () =>
    withRollback(async (tx) => {
      const insert = async (topic: string, status: string, ageDays: number) => {
        const [row] = await tx<{ id: string }[]>`
          insert into app.outbox (topic, payload, status, processed_at)
          values (${topic}, '{}'::jsonb, ${status}::app.outbox_status, now() - make_interval(days => ${ageDays})) returning id::text as id`;
        return row!.id;
      };
      const oldFailed = await insert("email.notice", "failed", 31);
      const oldDead = await insert("email.notice", "dead", 31);
      const recentFailed = await insert("email.notice", "failed", 1);
      const oldInviteFailed = await insert("auth.invite", "failed", 31);
      const [pending] = await tx<{ id: string }[]>`insert into app.outbox (topic, payload) values ('email.notice', '{}'::jsonb) returning id::text as id`;

      await tx`select app_private.daily_maintenance()`;
      const left = await tx<{ id: string }[]>`select id::text as id from app.outbox where id::text in ${tx([oldFailed, oldDead, recentFailed, oldInviteFailed, pending!.id])}`;
      expect(left.map((r) => r.id).sort()).toEqual([recentFailed, oldInviteFailed, pending!.id].sort());
    }));

  it("recentLoginIps returns an IPv4-mapped address as plain IPv4", () =>
    withRollback(async (tx) => {
      const subject = tag() + tag();
      await tx`select app_private.log_security_event('auth.login_failed', 'info'::app.security_severity, 401::smallint, ${createHash("sha256").update(subject).digest("hex")},
        null::uuid, null::uuid, null::uuid, '::ffff:198.51.100.8'::inet, null, null, '/login', ${`conta ${subject}`}, null, '{}'::jsonb)`;
      expect(await recentLoginIpsSql(executorFor(tx), subject)).toEqual(["198.51.100.8"]);
    }));
});
