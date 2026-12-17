import { createHash } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordConsents } from "@/modules/identity/infrastructure/identity-sql";
import { saoPauloToday, type LegalDocType, type PrivacyActor } from "@/modules/privacy";
import { effectiveSql } from "@/modules/privacy/infrastructure/legal-sql";
import { acceptSql, cancelScheduledSql, discardDraftSql, pendingSql, publishSql, saveDraftSql } from "@/modules/privacy/infrastructure/legal-write-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { CHECK_VIOLATION, PERMISSION_DENIED, RAISED, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const request = { ip: "203.0.113.9", userAgent: "vitest" };

/** The admin is the transaction jwt sub, as withSystemTransaction sets it (the audit author). */
async function superAdmin(tx: Tx): Promise<PrivacyActor> {
  const id = users[9]!;
  await createAccount(tx, id);
  await assignRole(tx, id, "super_admin");
  await tx`select set_config('request.jwt.claim.sub', ${id}, true)`;
  return { accountId: id, requestIp: null, isSuperAdmin: true };
}

async function addVersion(tx: Tx, type: LegalDocType, version: string, effective: string, requires = false, body = `Texto ${version}`) {
  await tx`insert into app.legal_documents (doc_type, version, body_hash, title, body, effective_at, requires_reacceptance)
           values (${type}::app.consent_doc, ${version}, ${hashOf(body)}, 'Documento', ${body}, now() + ${effective}::interval, ${requires})`;
}

const plan = (extra: Partial<Parameters<typeof publishSql>[2]> = {}) => ({
  docType: "termos_uso" as const, title: "Termos de Uso", body: "## Novo\n\nTexto **novo**.", effectiveOn: saoPauloToday(new Date()), requiresReacceptance: true, ...extra,
});

async function consentsOf(tx: Tx, accountId: string, type: LegalDocType) {
  return (await tx<{ version: string }[]>`select version from app.consents where account_id = ${accountId} and doc_type = ${type}::app.consent_doc order by version`).map((r) => r.version);
}

describe("migration D126 backfill and constraints", () => {
  it("keeps every stored text tied to its hash and registers the code versions", () =>
    withRollback(async (tx) => {
      const rows = await tx<{ doc_type: string; version: string; body: string | null; body_hash: string; effective_at: Date; published_at: Date }[]>`
        select doc_type, version, body, body_hash, effective_at, published_at from app.legal_documents`;
      for (const r of rows) if (r.body !== null) expect(hashOf(r.body), `${r.doc_type}@${r.version}`).toBe(r.body_hash);
      const find = (t: string, v: string) => rows.find((r) => r.doc_type === t && r.version === v);
      expect(find("termos_uso", "2026-11-22")?.body).toContain("Izcool pass");
      expect(find("privacidade", "2026-09-28")?.body).toContain("Coletamos nome");
      // An older stored version of the terms, when present, got its text back through the hash check.
      const old = find("termos_uso", "2026-09-30");
      if (old) expect(old.body).toContain("não pelo izcool pass");
      for (const r of rows) expect(r.effective_at).toBeInstanceOf(Date);
    }));

  it("refuses a body whose hash differs", () =>
    withRollback(async (tx) => {
      await expectPgError(
        attempt(tx, (sp) => sp`insert into app.legal_documents (doc_type, version, body_hash, title, body) values ('contrato_escola', '2030-01-01', ${"0".repeat(64)}, 'Contrato', 'texto')`),
        CHECK_VIOLATION,
      );
    }));

  it("makes a published text immutable and protects in-force versions from deletion", () =>
    withRollback(async (tx) => {
      await addVersion(tx, "contrato_escola", "2030-01-01", "-1 day");
      for (const change of [
        (sp: Tx) => sp`update app.legal_documents set title = 'Outro título' where doc_type = 'contrato_escola' and version = '2030-01-01'`,
        (sp: Tx) => sp`update app.legal_documents set requires_reacceptance = true where doc_type = 'contrato_escola' and version = '2030-01-01'`,
        (sp: Tx) => sp`update app.legal_documents set effective_at = now() + interval '1 day' where doc_type = 'contrato_escola' and version = '2030-01-01'`,
        (sp: Tx) => sp`update app.legal_documents set body = 'outro', body_hash = ${hashOf("outro")} where doc_type = 'contrato_escola' and version = '2030-01-01'`,
        (sp: Tx) => sp`delete from app.legal_documents where doc_type = 'contrato_escola' and version = '2030-01-01'`,
      ]) await expectPgError(attempt(tx, change), RAISED);
    }));

  // Needs migration 20261123000200 (published_at joins the guarded columns).
  it("also freezes published_at of a published version", () =>
    withRollback(async (tx) => {
      await addVersion(tx, "contrato_escola", "2030-03-01", "-1 day");
      await expectPgError(
        attempt(tx, (sp) => sp`update app.legal_documents set published_at = now() - interval '1 hour' where doc_type = 'contrato_escola' and version = '2030-03-01'`),
        RAISED,
      );
    }));

  it("lets a scheduled version without consents be deleted, but not one with consents", () =>
    withRollback(async (tx) => {
      const [account] = users as [string];
      await createAccount(tx, account);
      await addVersion(tx, "contrato_escola", "2030-02-01", "10 days");
      await addVersion(tx, "termo_parceiro", "2030-02-01", "10 days");
      await tx`insert into app.consents (account_id, subject_digest, doc_type, version) values (${account}, ${"a".repeat(64)}, 'termo_parceiro', '2030-02-01')`;
      await tx`delete from app.legal_documents where doc_type = 'contrato_escola' and version = '2030-02-01'`;
      await expectPgError(attempt(tx, (sp) => sp`delete from app.legal_documents where doc_type = 'termo_parceiro' and version = '2030-02-01'`), RAISED);
    }));
});

describe("effective version in SQL and activation", () => {
  it("picks the version in force and ignores a scheduled one", () =>
    withRollback(async (tx) => {
      await addVersion(tx, "contrato_escola", "2030-03-01", "-2 days");
      await addVersion(tx, "contrato_escola", "2030-03-02", "-1 day");
      await addVersion(tx, "contrato_escola", "2030-03-03", "5 days");
      const [doc] = await effectiveSql(executorFor(tx), ["contrato_escola"], new Date());
      expect(doc?.version).toBe("2030-03-02");
      expect(doc?.body).toBe("Texto 2030-03-02");
    }));

  it("records activation consent against the published version, with its stored hash", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const [user] = users as [string];
      await createAccount(tx, user);
      const out = await publishSql(executorFor(tx), admin, plan());
      expect(out.kind).toBe("published");
      await recordConsents(executorFor(tx), { accountId: user, email: "Maria@Escola.com", ip: null, userAgent: null });
      const version = out.kind === "published" ? out.version : "";
      expect(await consentsOf(tx, user, "termos_uso")).toEqual([version]);
      const [row] = await tx<{ body_hash: string }[]>`select body_hash from app.legal_documents where doc_type = 'termos_uso' and version = ${version}`;
      expect(row?.body_hash).toBe(hashOf(plan().body));
    }));
});

describe("publishing, scheduling and cancelling", () => {
  it("publishes in one transaction: row, draft removed, audit written", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      await saveDraftSql(ex, admin, { docType: "termos_uso", title: "Rascunho", body: "x", requiresReacceptance: true, effectiveOn: null });
      const out = await publishSql(ex, admin, plan());
      expect(out).toMatchObject({ kind: "published" });
      expect((await tx`select 1 from app.legal_document_drafts where doc_type = 'termos_uso'`).length).toBe(0);
      const [doc] = await tx<{ published_by: string; requires_reacceptance: boolean }[]>`
        select published_by, requires_reacceptance from app.legal_documents where doc_type = 'termos_uso' and version = ${out.kind === "published" ? out.version : ""}`;
      expect(doc).toEqual({ published_by: admin.accountId, requires_reacceptance: true });
      const [audit] = await tx<{ actor_account_id: string; after: { doc_type: string; body_hash: string } }[]>`
        select actor_account_id, after from app.audit_logs where action = 'legal_document.published' order by seq desc limit 1`;
      expect(audit?.actor_account_id).toBe(admin.accountId);
      expect(audit?.after).toMatchObject({ doc_type: "termos_uso", body_hash: hashOf(plan().body) });
    }));

  it("names a second version of the same day .2 and allows one pending schedule per document", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const today = saoPauloToday(new Date());
      const first = await publishSql(ex, admin, plan({ body: "Primeira" }));
      const second = await publishSql(ex, admin, plan({ body: "Segunda" }));
      expect(first.kind === "published" && second.kind === "published" && second.version.startsWith(today)).toBe(true);
      expect(first.kind === "published" && second.kind === "published" && first.version !== second.version).toBe(true);

      const future = new Date(Date.now() + 10 * 86_400_000);
      const scheduled = await publishSql(ex, admin, plan({ effectiveOn: saoPauloToday(future), body: "Agendada" }));
      expect(scheduled.kind).toBe("published");
      expect(await publishSql(ex, admin, plan({ effectiveOn: saoPauloToday(new Date(Date.now() + 20 * 86_400_000)), body: "Outra" }))).toMatchObject({ kind: "scheduled_exists" });
    }));

  it("cancels only a future version without consents and audits it", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const [account] = users.slice(0, 1) as [string];
      await createAccount(tx, account);
      const future = saoPauloToday(new Date(Date.now() + 10 * 86_400_000));
      const out = await publishSql(ex, admin, plan({ effectiveOn: future }));
      const version = out.kind === "published" ? out.version : "";
      await tx`insert into app.consents (account_id, subject_digest, doc_type, version) values (${account}, ${"b".repeat(64)}, 'termos_uso', ${version})`;
      expect(await cancelScheduledSql(ex, admin, "termos_uso", version)).toBe("has_consents");
      await tx`delete from app.consents where account_id = ${account} and version = ${version}`;
      expect(await cancelScheduledSql(ex, admin, "termos_uso", version)).toBe("cancelled");
      expect(await cancelScheduledSql(ex, admin, "termos_uso", version)).toBe("not_found");
      expect(await cancelScheduledSql(ex, admin, "termos_uso", "2026-11-22")).toBe("not_scheduled");
      const [audit] = await tx`select 1 from app.audit_logs where action = 'legal_document.schedule_cancelled' limit 1`;
      expect(audit).toBeDefined();
    }));

  it("refuses an account that is not an active super admin, inside the database", () =>
    withRollback(async (tx) => {
      const [user] = users.slice(1, 2) as [string];
      await createAccount(tx, user);
      const impostor: PrivacyActor = { accountId: user, requestIp: null, isSuperAdmin: true };
      const ex = executorFor(tx);
      expect(await publishSql(ex, impostor, plan())).toEqual({ kind: "forbidden" });
      expect(await saveDraftSql(ex, impostor, { docType: "termos_uso", title: "x", body: "y", requiresReacceptance: false, effectiveOn: null })).toBe("forbidden");
      expect(await discardDraftSql(ex, impostor, "termos_uso")).toBe("forbidden");
      expect(await cancelScheduledSql(ex, impostor, "termos_uso", "2026-11-22")).toBe("forbidden");
    }));
});

describe("pending acceptances (gate rule in the database)", () => {
  const versionsOf = async (tx: Tx, accountId: string) => (await pendingSql(executorFor(tx), accountId)).map((p) => `${p.docType}@${p.version}`);

  it("is pending for an account that never accepted, and clears after activation consent", () =>
    withRollback(async (tx) => {
      const [user] = users.slice(2, 3) as [string];
      await createAccount(tx, user);
      const before = await versionsOf(tx, user);
      expect(before.some((v) => v.startsWith("termos_uso@"))).toBe(true);
      expect(before.some((v) => v.startsWith("privacidade@"))).toBe(true);
      await recordConsents(executorFor(tx), { accountId: user, email: "a@b.com", ip: null, userAgent: null });
      expect(await versionsOf(tx, user)).toEqual([]);
    }));

  it("asks again only when the publication required re-acceptance", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const [user] = users.slice(2, 3) as [string];
      await createAccount(tx, user);
      await recordConsents(executorFor(tx), { accountId: user, email: "a@b.com", ip: null, userAgent: null });
      await addVersion(tx, "termos_uso", "2031-01-01", "-1 hour", false);
      expect(await versionsOf(tx, user)).toEqual([]);
      await addVersion(tx, "termos_uso", "2031-01-02", "-30 minutes", true);
      expect(await versionsOf(tx, user)).toEqual(["termos_uso@2031-01-02"]);
      expect(admin.isSuperAdmin).toBe(true);
    }));

  it("ignores a scheduled version until it takes effect", () =>
    withRollback(async (tx) => {
      const [user] = users.slice(2, 3) as [string];
      await createAccount(tx, user);
      await recordConsents(executorFor(tx), { accountId: user, email: "a@b.com", ip: null, userAgent: null });
      await addVersion(tx, "termos_uso", "2031-02-01", "3 days", true);
      expect(await versionsOf(tx, user)).toEqual([]);
    }));

  it("asks the contract only of the role that must sign it", () =>
    withRollback(async (tx) => {
      const [owner, plain] = users.slice(3, 5) as [string, string];
      await createAccount(tx, owner);
      await createAccount(tx, plain);
      await assignRole(tx, owner, "partner_owner", { partnerId: await createPartner(tx) });
      await addVersion(tx, "termo_parceiro", "2031-03-01", "-1 hour");
      await addVersion(tx, "contrato_escola", "2031-03-01", "-1 hour");
      expect((await versionsOf(tx, owner)).filter((v) => !v.startsWith("termos_uso") && !v.startsWith("privacidade"))).toEqual(["termo_parceiro@2031-03-01"]);
      expect((await versionsOf(tx, plain)).filter((v) => !v.startsWith("termos_uso") && !v.startsWith("privacidade"))).toEqual([]);
    }));
});

describe("acceptDocuments", () => {
  it("records consent for the session's account only, for versions in force and pending", () =>
    withRollback(async (tx) => {
      const [owner, bystander] = users.slice(3, 5) as [string, string];
      await createAccount(tx, owner);
      await createAccount(tx, bystander);
      await assignRole(tx, owner, "partner_owner", { partnerId: await createPartner(tx) });
      await addVersion(tx, "termo_parceiro", "2031-04-01", "-1 hour");
      const ex = executorFor(tx);
      const item = { docType: "termo_parceiro" as const, version: "2031-04-01" };
      await tx`select set_config('request.jwt.claim.sub', ${owner}, true)`; // withSystemTransaction does this in production
      expect(await acceptSql(ex, owner, [item], request)).toEqual({ kind: "accepted", count: 1 });
      expect(await consentsOf(tx, owner, "termo_parceiro")).toEqual(["2031-04-01"]);
      expect(await consentsOf(tx, bystander, "termo_parceiro")).toEqual([]);
      const [consent] = await tx<{ ip: string; len: number }[]>`select host(ip) as ip, length(subject_digest) as len from app.consents where account_id = ${owner} and doc_type = 'termo_parceiro'`;
      expect(consent).toEqual({ ip: "203.0.113.9", len: 64 });
      const [audit] = await tx`select 1 from app.audit_logs where action = 'consent.accepted' and actor_account_id = ${owner} limit 1`;
      expect(audit).toBeDefined();
    }));

  it("refuses a version that is not in force, already accepted or not required of the account", () =>
    withRollback(async (tx) => {
      const [owner, plain] = users.slice(3, 5) as [string, string];
      await createAccount(tx, owner);
      await createAccount(tx, plain);
      await assignRole(tx, owner, "partner_owner", { partnerId: await createPartner(tx) });
      await addVersion(tx, "termo_parceiro", "2031-05-01", "-1 hour");
      await addVersion(tx, "termo_parceiro", "2031-05-02", "2 days");
      const ex = executorFor(tx);
      expect(await acceptSql(ex, owner, [{ docType: "termo_parceiro", version: "2031-05-02" }], request)).toEqual({ kind: "not_pending" });
      expect(await acceptSql(ex, plain, [{ docType: "termo_parceiro", version: "2031-05-01" }], request)).toEqual({ kind: "not_pending" });
      expect(await acceptSql(ex, owner, [{ docType: "termo_parceiro", version: "2031-05-01" }], request)).toMatchObject({ kind: "accepted" });
      expect(await acceptSql(ex, owner, [{ docType: "termo_parceiro", version: "2031-05-01" }], request)).toEqual({ kind: "not_pending" });
      expect(await consentsOf(tx, plain, "termo_parceiro")).toEqual([]);
    }));
});

describe("drafts and session access", () => {
  it("keeps drafts out of reach of sessions", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      await saveDraftSql(executorFor(tx), admin, { docType: "termos_uso", title: "Rascunho", body: "x", requiresReacceptance: false, effectiveOn: "2030-01-01" });
      await expectPgError(asUser(tx, admin.accountId, (s) => s`select * from app.legal_document_drafts`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin.accountId, (s) => s`insert into app.legal_document_drafts (doc_type) values ('privacidade')`), PERMISSION_DENIED);
    }));

  it("lets sessions read the versions but not write them", () =>
    withRollback(async (tx) => {
      const [user] = users.slice(5, 6) as [string];
      await createAccount(tx, user);
      const rows = await asUser(tx, user, (s) => s`select doc_type, version, title, body from app.legal_documents where doc_type = 'termos_uso'`);
      expect(rows.length).toBeGreaterThan(0);
      await expectPgError(asUser(tx, user, (s) => s`update app.legal_documents set requires_reacceptance = true where doc_type = 'termos_uso'`), PERMISSION_DENIED);
    }));
});
