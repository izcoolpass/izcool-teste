import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ClosureSubmission } from "@/modules/membership/application/account-closure";
import { closureAccountSql, lastClosureRequestSql, submitClosureSql, withdrawClosureSql } from "@/modules/membership/infrastructure/account-closure-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/** D161 — a staff account asks the team to close it: one audit row + one queued mail, once per 24 h. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const compose = (): ClosureSubmission => ({
  contact: { name: "Ana", email: "contato@pessoa.test", phone: null, bestTime: null, message: "Quero encerrar a conta." },
  mail: { to: ["contato@izcool.com.br"], replyTo: "contato@pessoa.test", subject: "Pedido", body: "linha" },
  auditAfter: { roles: [], contact_phone: false },
});

/** As withSystemTransaction sets it: the account is the audit author, the IP goes to the audit row. */
async function actingAs(tx: Tx, accountId: string) {
  await tx`select set_config('request.jwt.claim.sub', ${accountId}, true), set_config('app.request_ip', '203.0.113.9', true)`;
}

async function contract(tx: Tx, type: "contrato_escola" | "termo_parceiro", accountId: string) {
  const body = `Texto ${type} closure`;
  await tx`insert into app.legal_documents (doc_type, version, body_hash, title, body, effective_at)
           values (${type}::app.consent_doc, '2031-01-01', ${createHash("sha256").update(body, "utf8").digest("hex")}, 'Documento', ${body}, now() - interval '1 day')`;
  await tx`insert into app.consents (account_id, subject_digest, doc_type, version) values (${accountId}, ${"c".repeat(64)}, ${type}::app.consent_doc, '2031-01-01')`;
}

describe("account closure request (D161)", () => {
  it("reads every role with its scope, counts and contracts, and never a CPF", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const me = users[0]!;
      await createAccount(tx, me);
      const school = await createSchool(tx, { limit: 150 });
      await createMember(tx, school);
      await createMember(tx, school, { status: "cancelled" });
      const partner = await createPartner(tx);
      await createPartnership(tx, school, partner);
      await assignRole(tx, me, "school_admin", { schoolId: school });
      await assignRole(tx, me, "partner_owner", { partnerId: partner });
      await contract(tx, "contrato_escola", me);

      const account = await closureAccountSql(exec, me);
      expect(account?.id).toBe(me);
      const institution = account!.roles.find((r) => r.role === "school_admin")!.institution!;
      expect(institution).toMatchObject({ id: school, kind: "school", status: "active", memberLimit: 150, activeMembers: 1 });
      expect(institution.contract?.version).toBe("2031-01-01");
      const store = account!.roles.find((r) => r.role === "partner_owner")!.store!;
      expect(store).toMatchObject({ id: partner, activePartnerships: 1, contract: null });
      expect(JSON.stringify(account)).not.toMatch(/cpf/i);
    }));

  it("writes one audit row and one outbox mail, then refuses a second request within 24 h", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const me = users[0]!;
      await createAccount(tx, me);
      await assignRole(tx, me, "school_admin", { schoolId: await createSchool(tx) });
      await actingAs(tx, me);

      expect(await lastClosureRequestSql(exec, me)).toBeNull();
      expect(await submitClosureSql(exec, me, compose)).toBe("sent");
      const audits = await tx`select actor_account_id, after, host(ip) as ip from app.audit_logs where action = 'account.closure_requested' and entity_id = ${me}`;
      expect(audits).toHaveLength(1);
      expect(audits[0]!.actor_account_id).toBe(me);
      expect(audits[0]!.ip).toBe("203.0.113.9");
      const mails = await tx`select payload from app.outbox where topic = 'email.notice' and dedupe_key like ${`account_closure:${me}:%`}`;
      expect(mails).toHaveLength(1);
      expect(mails[0]!.payload).toMatchObject({ kind: "account_closure_request", replyTo: "contato@pessoa.test" });

      expect(await lastClosureRequestSql(exec, me)).toBeInstanceOf(Date);
      expect(await submitClosureSql(exec, me, compose)).toBe("already_open");
      await withdrawClosureSql(exec, me);
      const again = await submitClosureSql(exec, me, compose);
      expect(typeof again === "object" && again.tooSoon > new Date()).toBe(true);
      expect(await tx`select 1 from app.outbox where dedupe_key like ${`account_closure:${me}:%`}`).toHaveLength(1);
    }));

  it("refuses an account without an active role (members use D148)", () =>
    withRollback(async (tx) => {
      const exec = executorFor(tx);
      const me = users[0]!;
      await createAccount(tx, me);
      await createMember(tx, await createSchool(tx), { accountId: me });
      await actingAs(tx, me);
      expect(await submitClosureSql(exec, me, compose)).toBe("no_role");
      expect(await tx`select 1 from app.audit_logs where action = 'account.closure_requested' and entity_id = ${me}`).toHaveLength(0);
    }));
});
