import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planPartnerEdit, partnerEditInput } from "@/modules/partners/domain/partner-edit";
import { editPartnerSql } from "@/modules/partners/infrastructure/partner-edit-sql";
import { planSchoolEdit, schoolEditInput } from "@/modules/tenancy/domain/school-edit";
import { editSchoolSql } from "@/modules/tenancy/infrastructure/school-edit-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createPartner, createSchool } from "../support/fixtures";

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

const REASON = "Correção pedida pelo contrato";
const CNPJ_A = "11.222.333/0001-81";
const CNPJ_B = "11.444.777/0001-61";

async function world(tx: Tx) {
  const [admin, coordinator, owner] = users as [string, string, string];
  const schoolId = await createSchool(tx, { prefix: "ZZAA", limit: 50 });
  const otherSchool = await createSchool(tx, { prefix: "ZZBB" });
  for (const id of [admin, coordinator, owner]) await createAccount(tx, id);
  await assignRole(tx, admin, "super_admin");
  await assignRole(tx, coordinator, "school_admin", { schoolId });
  const partnerId = await createPartner(tx);
  await assignRole(tx, owner, "partner_owner", { partnerId });
  return { admin, coordinator, owner, schoolId, otherSchool, partnerId };
}

function editSchool(tx: Tx, accountId: string, schoolId: string, raw: Record<string, string>) {
  const patch = schoolEditInput.parse({ schoolId, reason: REASON, ...raw });
  return asUser(tx, accountId, (sp) => editSchoolSql(executorFor(sp), { schoolId, reason: patch.reason }, (current, facts) => planSchoolEdit(current, patch, facts)));
}

const base = (name = "Colégio Novo"): Record<string, string> => ({ name, city: "Recife", state: "PE", planId: "essencial", networkId: "", whatsapp: "", memberLimit: "50" });

describe("the super admin edits a school (D133)", () => {
  it("writes only the changed columns and one support audit row with names, never the phone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const network = await createNetwork(tx);
      const out = await editSchool(tx, w.admin, w.schoolId, { ...base(), networkId: network, whatsapp: "(81) 98765-4321", memberLimit: "80" });
      expect(out).toEqual({ changed: expect.arrayContaining(["name", "city", "state", "network", "whatsapp", "member_limit"]) });
      const [s] = await tx`select name, city, state, network_id, member_limit, slug, member_code_prefix from app.schools where id = ${w.schoolId}`;
      expect(s).toMatchObject({ name: "Colégio Novo", city: "Recife", state: "PE", network_id: network, member_limit: 80, member_code_prefix: "ZZAA" });
      const [st] = await tx`select whatsapp_number from app.school_settings where school_id = ${w.schoolId}`;
      expect(st?.whatsapp_number).toBe("+5581987654321");
      const audits = await tx`select actor_account_id, school_id, entity_id, justification, before, after from app.audit_logs where action = 'support.school_update' and entity_id = ${w.schoolId}`;
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actor_account_id: w.admin, school_id: w.schoolId, justification: REASON });
      expect(audits[0]?.after).toMatchObject({ name: "Colégio Novo", city: "Recife", member_limit: "80", whatsapp: "changed" });
      expect(audits[0]?.before).toMatchObject({ network: null, whatsapp: null });
      expect(JSON.stringify(audits[0])).not.toContain("98765");
    }));

  it("nothing changed writes nothing; a limit below the active members is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [current] = await tx`select name, city, state from app.schools where id = ${w.schoolId}`;
      expect(await editSchool(tx, w.admin, w.schoolId, { ...base(String(current?.name)), city: String(current?.city ?? ""), state: String(current?.state ?? "") })).toMatchObject({ refusal: expect.anything() });
      for (let i = 0; i < 3; i += 1) await createMember(tx, w.schoolId);
      const low = await editSchool(tx, w.admin, w.schoolId, { ...base(), memberLimit: "2" });
      expect(low).toMatchObject({ refusal: { reason: "invalid", fields: { memberLimit: [expect.stringContaining("3")] } } });
      expect(await tx`select 1 from app.audit_logs where action = 'support.school_update' and entity_id = ${w.schoolId}`).toHaveLength(0);
    }));

  it("slug and prefix change only while the school has no members; the trigger enforces it too", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await editSchool(tx, w.admin, w.schoolId, { ...base(), slug: "novo-slug", memberCodePrefix: "NOVO" })).toEqual({ changed: expect.arrayContaining(["slug", "member_code_prefix"]) });
      await createMember(tx, w.schoolId);
      const locked = await editSchool(tx, w.admin, w.schoolId, { ...base(), slug: "outro-slug" });
      expect(locked).toMatchObject({ refusal: { reason: "invalid", fields: { slug: [expect.any(String)] } } });
      await expectPgError(asUser(tx, w.admin, (sp) => sp`update app.schools set member_code_prefix = 'LOCK' where id = ${w.schoolId}`), "P0001");
    }));

  it("a prefix of another school is a unique violation", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(editSchool(tx, w.admin, w.schoolId, { ...base(), memberCodePrefix: "ZZBB" }), UNIQUE_VIOLATION);
    }));

  it("the coordination cannot use the support edit", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const patch = schoolEditInput.parse({ schoolId: w.schoolId, reason: REASON, ...base("Nome trocado pela coordenação") });
      // RLS hides the row from the locked read (not_found) or the update (42501); either way nothing is written.
      const outcome = await asUser(tx, w.coordinator, (sp) => editSchoolSql(executorFor(sp), { schoolId: w.schoolId, reason: REASON }, (c, f) => planSchoolEdit(c, patch, f))).catch((error: unknown) => error);
      expect(outcome === "not_found" || (outcome as { code?: string }).code === "42501").toBe(true);
      const [s] = await tx`select name from app.schools where id = ${w.schoolId}`;
      expect(s?.name).not.toBe("Nome trocado pela coordenação");
    }));
});

function editPartner(tx: Tx, accountId: string, partnerId: string, raw: Record<string, string>) {
  const patch = partnerEditInput.parse({ partnerId, reason: REASON, ...raw });
  return asUser(tx, accountId, (sp) => editPartnerSql(executorFor(sp), { partnerId, reason: REASON }, (current, names) => planPartnerEdit(current, patch, names)));
}

const store = (over: Record<string, string> = {}): Record<string, string> => ({
  tradeName: "Padaria Nova", legalName: "", cnpj: "", categoryId: "alimentacao", description: "", phone: "", whatsapp: "", instagram: "", website: "", avgTicket: "50,00", ...over,
});

describe("the super admin edits a store (D133)", () => {
  it("changes data and corrects a CNPJ that the owner could not; the audit keeps business data and not the phone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.partners set cnpj = '11222333000181' where id = ${w.partnerId}`;
      const out = await editPartner(tx, w.admin, w.partnerId, store({ cnpj: CNPJ_B, phone: "(81) 3333-4444", website: "padaria.com.br", avgTicket: "62,50" }));
      expect(out).toEqual({ changed: expect.arrayContaining(["trade_name", "cnpj", "phone", "website", "avg_ticket"]) });
      const [p] = await tx`select trade_name, cnpj, website, avg_ticket::text as avg_ticket from app.partners where id = ${w.partnerId}`;
      expect(p).toMatchObject({ trade_name: "Padaria Nova", cnpj: "11444777000161", website: "https://padaria.com.br", avg_ticket: "62.50" });
      const [audit] = await tx`select actor_account_id, partner_id, school_id, justification, before, after from app.audit_logs where action = 'support.partner_update' and entity_id = ${w.partnerId}`;
      expect(audit).toMatchObject({ actor_account_id: w.admin, partner_id: w.partnerId, school_id: null, justification: REASON });
      expect(audit?.before).toMatchObject({ cnpj: "11222333000181", phone: null });
      expect(audit?.after).toMatchObject({ cnpj: "11444777000161", phone: "changed" });
      expect(JSON.stringify(audit)).not.toContain("33334444");
    }));

  it("nothing changed is refused, a cleared CNPJ is refused, an unknown category is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.partners set cnpj = '11222333000181' where id = ${w.partnerId}`;
      const [p] = await tx`select trade_name from app.partners where id = ${w.partnerId}`;
      expect(await editPartner(tx, w.admin, w.partnerId, store({ tradeName: String(p?.trade_name), cnpj: CNPJ_A }))).toEqual({ refusal: { ok: false, reason: "nothing_changed" } });
      expect(await editPartner(tx, w.admin, w.partnerId, store({ cnpj: "" }))).toMatchObject({ refusal: { reason: "invalid", fields: { cnpj: [expect.any(String)] } } });
      expect(await editPartner(tx, w.admin, w.partnerId, store({ cnpj: CNPJ_A, categoryId: "nao_existe" }))).toMatchObject({ refusal: { reason: "invalid", fields: { categoryId: [expect.any(String)] } } });
      expect(await tx`select 1 from app.audit_logs where action = 'support.partner_update' and entity_id = ${w.partnerId}`).toHaveLength(0);
    }));

  it("a CNPJ used by another store is a unique violation", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const other = await createPartner(tx);
      await tx`update app.partners set cnpj = '11444777000161' where id = ${other}`;
      await expectPgError(editPartner(tx, w.admin, w.partnerId, store({ cnpj: CNPJ_B })), UNIQUE_VIOLATION);
    }));

  it("the owner still cannot change a set CNPJ, and the school coordination cannot edit a store", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.partners set cnpj = '11222333000181' where id = ${w.partnerId}`;
      await expectPgError(asUser(tx, w.owner, (sp) => sp`update app.partners set cnpj = '11444777000161' where id = ${w.partnerId}`), "P0001", /cnpj is immutable/);
      const updated = await asUser(tx, w.coordinator, (sp) => sp`update app.partners set trade_name = 'Invadida' where id = ${w.partnerId} returning id`);
      expect(updated).toHaveLength(0);
    }));
});
