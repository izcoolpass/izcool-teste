import { afterAll, describe, expect, it } from "vitest";
import { readAccountProfileSql, updateAccountProfileSql } from "@/modules/identity/infrastructure/account-profile-repo";
import { createLocationSql, updateLocationSql } from "@/modules/partners/infrastructure/partner-sql";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, expectPgError, CHECK_VIOLATION, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner } from "../support/fixtures";

/**
 * The account page's writes and the Brazilian address columns, through the real queries and under
 * RLS: the caller is the person's own session, and the column grants are the second lock.
 */
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

async function twoAccounts(tx: Tx) {
  const [a, b] = (await testUserIds()).slice(4, 6) as [string, string];
  await createAccount(tx, a);
  await createAccount(tx, b);
  return { a, b };
}

describe("account page (own name and phone)", () => {
  it("lets a person change their own name and phone, and reads them back", () =>
    withRollback(async (tx) => {
      const { a } = await twoAccounts(tx);
      const saved = await asUser(tx, a, (sp) => updateAccountProfileSql(executorFor(sp), a, { fullName: "Lúcia Souza Lojista", phone: "+5562999991234" }));
      expect(saved).toBe("ok");
      const profile = await asUser(tx, a, (sp) => readAccountProfileSql(executorFor(sp), a));
      expect(profile).toMatchObject({ fullName: "Lúcia Souza Lojista", phone: "+5562999991234" });
      expect(profile?.email).toMatch(/@acc\.test$/);
    }));

  it("can clear the phone", () =>
    withRollback(async (tx) => {
      const { a } = await twoAccounts(tx);
      await asUser(tx, a, (sp) => updateAccountProfileSql(executorFor(sp), a, { fullName: "Nome Qualquer", phone: "+5562999991234" }));
      await asUser(tx, a, (sp) => updateAccountProfileSql(executorFor(sp), a, { fullName: "Nome Qualquer", phone: null }));
      expect((await asUser(tx, a, (sp) => readAccountProfileSql(executorFor(sp), a)))?.phone).toBeNull();
    }));

  it("never reaches another person's row: nothing is written and nothing changes", () =>
    withRollback(async (tx) => {
      const { a, b } = await twoAccounts(tx);
      const [before] = await tx<{ full_name: string }[]>`select full_name from app.accounts where id = ${b}`;
      expect(await asUser(tx, a, (sp) => updateAccountProfileSql(executorFor(sp), b, { fullName: "Invadida Invasora", phone: null }))).toBe("not_found");
      const [after] = await tx<{ full_name: string }[]>`select full_name from app.accounts where id = ${b}`;
      expect(after?.full_name).toBe(before?.full_name);
    }));

  it("keeps every other column out of reach: status, e-mail and the MFA flag", () =>
    withRollback(async (tx) => {
      const { a } = await twoAccounts(tx);
      for (const statement of ["status = 'suspended'", "email = 'outro@acc.test'", "mfa_required = false"]) {
        await expectPgError(attempt(tx, (sp) => asUser(sp, a, (inner) => inner.unsafe(`update app.accounts set ${statement} where id = '${a}'`))), PERMISSION_DENIED);
      }
    }));

  it("keeps the phone shaped like E.164 even for a direct write", () =>
    withRollback(async (tx) => {
      const { a } = await twoAccounts(tx);
      await expectPgError(attempt(tx, (sp) => asUser(sp, a, (inner) => inner.unsafe(`update app.accounts set phone = '62999991234' where id = '${a}'`))), CHECK_VIOLATION);
    }));

  it("audits that the profile changed, never the name or the phone", () =>
    withRollback(async (tx) => {
      const { a } = await twoAccounts(tx);
      await asUser(tx, a, (sp) => updateAccountProfileSql(executorFor(sp), a, { fullName: "Segredo Pessoal Silva", phone: "+5562988887777" }));
      const [row] = await tx<{ after: unknown }[]>`select after from app.audit_logs where action = 'account.profile' and entity_id = ${a} order by created_at desc limit 1`;
      expect(row?.after).toEqual({ fields: ["full_name", "phone"] });
      expect(JSON.stringify(row)).not.toMatch(/Segredo|988887777/);
    }));
});

describe("store address (número, bairro, complemento)", () => {
  it("is written and edited by the store owner with the three new columns", () =>
    withRollback(async (tx) => {
      const [owner] = (await testUserIds()).slice(6, 7) as [string];
      await createAccount(tx, owner);
      const partner = await createPartner(tx);
      await assignRole(tx, owner, "partner_owner", { partnerId: partner });
      const hours = { mon: [["08:00", "18:00"]] as [string, string][] };
      const input = { label: "Centro", address: "Praça Gaudêncio Rincon Segovia", streetNumber: "30", complement: "Sala 2", neighborhood: "Centro", city: "Pires do Rio", state: "GO" as const, postalCode: "75200000", isPrimary: true, hours };
      const created = await asUser(tx, owner, (sp) => createLocationSql(executorFor(sp), partner, input));
      const read = () => tx<{ street_number: string; complement: string | null; neighborhood: string }[]>`select street_number, complement, neighborhood from app.partner_locations where id = ${created.id}`;
      expect((await read())[0]).toEqual({ street_number: "30", complement: "Sala 2", neighborhood: "Centro" });
      await asUser(tx, owner, (sp) => updateLocationSql(executorFor(sp), partner, created.id, { ...input, streetNumber: "S/N", complement: null, neighborhood: "Zona Rural" }));
      expect((await read())[0]).toEqual({ street_number: "S/N", complement: null, neighborhood: "Zona Rural" });
    }));

  it("is refused when it is too long for its column, and an owner cannot edit another store's address", () =>
    withRollback(async (tx) => {
      const [owner, stranger] = (await testUserIds()).slice(6, 8) as [string, string];
      await createAccount(tx, owner);
      await createAccount(tx, stranger);
      const partner = await createPartner(tx);
      const other = await createPartner(tx);
      await assignRole(tx, owner, "partner_owner", { partnerId: partner });
      await assignRole(tx, stranger, "partner_owner", { partnerId: other });
      const base = { label: "Centro", address: "Rua das Flores", streetNumber: "30", complement: null, neighborhood: "Centro", city: "Pires do Rio", state: "GO" as const, postalCode: null, isPrimary: true, hours: {} };
      const created = await asUser(tx, owner, (sp) => createLocationSql(executorFor(sp), partner, base));
      await expectPgError(attempt(tx, (sp) => asUser(sp, owner, (inner) => createLocationSql(executorFor(inner), partner, { ...base, isPrimary: false, streetNumber: "1".repeat(11) }))), CHECK_VIOLATION);
      expect(await asUser(tx, stranger, (sp) => updateLocationSql(executorFor(sp), other, created.id, { ...base, neighborhood: "Invadido" }))).toBe("not_found");
      const [row] = await tx<{ neighborhood: string }[]>`select neighborhood from app.partner_locations where id = ${created.id}`;
      expect(row?.neighborhood).toBe("Centro");
    }));
});
