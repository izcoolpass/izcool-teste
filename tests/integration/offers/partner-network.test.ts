import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inviteExistingStoreSql, insertStoreWithOwner, ownerLookupSql } from "@/modules/partners/infrastructure/privileged-invite-store";
import {
  changePartnershipSql, createLocationSql, createStaffSql, removeLocationSql, setStaffPinSql, setStaffStatusSql, updateLocationSql, updateProfileSql, updateStaffSql,
} from "@/modules/partners/infrastructure/partner-sql";
import { conflictOf } from "@/modules/partners/infrastructure/pg-errors";
import { partnerProfileInput } from "@/modules/partners/domain/profile";
import type { SchoolCoordinator } from "@/modules/partners/application/ports";
import { acceptRoleInvitationSql } from "@/modules/tenancy/infrastructure/role-invitation-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createPartnership, createSchool, hex64 } from "../support/fixtures";

/** D102 — the partner network (migration 0028 + the store and school writes). Every test rolls back. */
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

/** Runs the callback as `accountId` under RLS, with an executor like the one the app builds from a user transaction. */
const as = <T>(tx: Tx, accountId: string, work: (exec: SqlExecutor) => Promise<T>) => asUser(tx, accountId, (sp) => work(executorFor(sp)));

const HOURS = { mon: [["09:00", "18:00"]] as [string, string][] };
const location = (label = "Centro", isPrimary = false) => ({ label, address: "Av. Paulista", streetNumber: "100", complement: null, neighborhood: "Bela Vista", city: "São Paulo", state: "SP" as const, postalCode: null, isPrimary, hours: HOURS });
const profile = (extra: Record<string, string> = {}) =>
  partnerProfileInput.parse({ tradeName: "Cantina Nova", legalName: "", cnpj: "", categoryId: "alimentacao", description: "", phone: "", whatsapp: "", instagram: "", website: "", avgTicket: "45,90", ...extra });

async function world(tx: Tx) {
  const [ownerA, ownerB, admin, staffUser] = users as [string, string, string, string];
  for (const u of [ownerA, ownerB, admin, staffUser]) await createAccount(tx, u);
  const school = await createSchool(tx);
  const partnerA = await createPartner(tx);
  const partnerB = await createPartner(tx);
  await assignRole(tx, ownerA, "partner_owner", { partnerId: partnerA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: partnerB });
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await assignRole(tx, staffUser, "school_staff", { schoolId: school });
  return { ownerA, ownerB, admin, staffUser, school, partnerA, partnerB };
}

describe("store profile (US6.3)", () => {
  it("the owner edits the own store, keeps the CNPJ once set, and cannot touch another store", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = profile({ cnpj: "11.222.333/0001-81", avgTicket: "45,90" });
      expect(await as(tx, w.ownerA, (e) => updateProfileSql(e, w.partnerA, first))).toBe("ok");
      const [row] = await tx`select trade_name, cnpj, avg_ticket::text as avg_ticket from app.partners where id = ${w.partnerA}`;
      expect(row).toEqual({ trade_name: "Cantina Nova", cnpj: "11222333000181", avg_ticket: "45.90" });
      // A later form with another (or empty) CNPJ never changes it.
      await as(tx, w.ownerA, (e) => updateProfileSql(e, w.partnerA, profile({ cnpj: "" })));
      expect((await tx`select cnpj from app.partners where id = ${w.partnerA}`)[0]!.cnpj).toBe("11222333000181");
      // The other store is invisible to this owner: nothing to update.
      expect(await as(tx, w.ownerA, (e) => updateProfileSql(e, w.partnerB, profile()))).toBe("not_found");
      expect((await tx`select count(*)::int as n from app.audit_logs where action = 'partner.profile' and partner_id = ${w.partnerA}`)[0]!.n).toBe(2);
    }));

  it("two stores cannot share a CNPJ", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await as(tx, w.ownerA, (e) => updateProfileSql(e, w.partnerA, profile({ cnpj: "11222333000181" })));
      try {
        await attempt(tx, (sp) => as(sp, w.ownerB, (e) => updateProfileSql(e, w.partnerB, profile({ cnpj: "11222333000181" }))));
        throw new Error("expected a unique violation");
      } catch (error) {
        expect(conflictOf(error)).toEqual({ conflict: { cnpj: ["Este CNPJ já está cadastrado em outra loja."] } });
      }
    }));
});

describe("locations (US6.4)", () => {
  it("the first becomes primary, a second does not, promoting one demotes the other, the primary cannot be removed while others exist", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = await as(tx, w.ownerA, (e) => createLocationSql(e, w.partnerA, location("Centro")));
      const second = await as(tx, w.ownerA, (e) => createLocationSql(e, w.partnerA, location("Zona Sul")));
      const primaries = () => tx`select label from app.partner_locations where partner_id = ${w.partnerA} and is_primary`;
      expect((await primaries()).map((r) => r.label)).toEqual(["Centro"]);

      expect(await as(tx, w.ownerA, (e) => updateLocationSql(e, w.partnerA, second.id, location("Zona Sul", true)))).toBe("ok");
      expect((await primaries()).map((r) => r.label)).toEqual(["Zona Sul"]);

      expect(await as(tx, w.ownerA, (e) => removeLocationSql(e, w.partnerA, second.id))).toBe("primary");
      expect(await as(tx, w.ownerA, (e) => removeLocationSql(e, w.partnerA, first.id))).toBe("ok");
      expect(await as(tx, w.ownerA, (e) => removeLocationSql(e, w.partnerA, second.id))).toBe("ok"); // the only one left
    }));

  it("another store's owner sees and changes nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const mine = await as(tx, w.ownerA, (e) => createLocationSql(e, w.partnerA, location()));
      expect(await as(tx, w.ownerB, (e) => updateLocationSql(e, w.partnerB, mine.id, location("Roubado")))).toBe("not_found");
      expect(await as(tx, w.ownerB, (e) => removeLocationSql(e, w.partnerB, mine.id))).toBe("not_found");
      expect((await tx`select label from app.partner_locations where id = ${mine.id}`)[0]!.label).toBe("Centro");
    }));
});

describe("attendants and PINs (US6.5, V11)", () => {
  const digest = () => hex64();

  it("a name is unique per store and an active PIN is unique per store; the same PIN works in another store", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const pin = digest();
      await as(tx, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Ana", locationId: null, pinDigest: pin, pinSealed: "sealed" }));
      const sameName = await attempt(tx, (sp) => as(sp, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "ana", locationId: null, pinDigest: digest(), pinSealed: "sealed" })).catch((e: unknown) => e));
      expect(conflictOf(sameName)).toEqual({ conflict: { displayName: ["Já existe um atendente com este nome na loja."] } });
      const samePin = await attempt(tx, (sp) => as(sp, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Bia", locationId: null, pinDigest: pin, pinSealed: "sealed" })).catch((e: unknown) => e));
      expect(conflictOf(samePin)).toEqual({ conflict: { pin: ["Outro atendente ativo já usa este PIN. Escolha outro."] } });
      // The digest is bound to the store by the app; at the DB level the same digest in another store is fine.
      await as(tx, w.ownerB, (e) => createStaffSql(e, w.partnerB, { displayName: "Ana", locationId: null, pinDigest: pin, pinSealed: "sealed" }));
    }));

  it("suspending keeps the row; reactivating collides with another active PIN; a new PIN fixes it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const pin = digest();
      const ana = await as(tx, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Ana", locationId: null, pinDigest: pin, pinSealed: "sealed" }));
      if (ana === "location_not_found") throw new Error("unexpected");
      expect(await as(tx, w.ownerA, (e) => setStaffStatusSql(e, w.partnerA, ana.id, "suspended"))).toBe("ok");
      await as(tx, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Bia", locationId: null, pinDigest: pin, pinSealed: "sealed" })); // frees the PIN
      const clash = await attempt(tx, (sp) => as(sp, w.ownerA, (e) => setStaffStatusSql(e, w.partnerA, ana.id, "active")).catch((e: unknown) => e));
      expect(conflictOf(clash)).not.toBeNull();
      expect(await as(tx, w.ownerA, (e) => setStaffPinSql(e, w.partnerA, ana.id, { pinDigest: digest(), pinSealed: "sealed" }))).toBe("ok");
      expect(await as(tx, w.ownerA, (e) => setStaffStatusSql(e, w.partnerA, ana.id, "active"))).toBe("ok");
      const audits = await tx`select after from app.audit_logs where action = 'partner.staff_pin' and partner_id = ${w.partnerA}`;
      expect(JSON.stringify(audits)).not.toMatch(/[0-9a-f]{64}/); // the digest never reaches the audit
    }));

  it("an address of another store is refused, and another owner cannot edit the attendant", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const foreign = await as(tx, w.ownerB, (e) => createLocationSql(e, w.partnerB, location()));
      expect(await as(tx, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Ana", locationId: foreign.id, pinDigest: digest(), pinSealed: "sealed" }))).toBe("location_not_found");
      const ana = await as(tx, w.ownerA, (e) => createStaffSql(e, w.partnerA, { displayName: "Ana", locationId: null, pinDigest: digest(), pinSealed: "sealed" }));
      if (ana === "location_not_found") throw new Error("unexpected");
      expect(await as(tx, w.ownerB, (e) => updateStaffSql(e, w.partnerB, ana.id, { displayName: "Roubada", locationId: null }))).toBe("not_found");
      expect(await as(tx, w.ownerB, (e) => setStaffPinSql(e, w.partnerB, ana.id, { pinDigest: digest(), pinSealed: "sealed" }))).toBe("not_found");
    }));
});

describe("parcerias (US6.2, V04)", () => {
  const decide = (to: "pending" | "active" | "paused" | "ended") => () => to;

  it("the store accepts a pending invite; the school pauses, resumes and ends; the guard refuses the wrong side", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const partnership = await createPartnership(tx, w.school, w.partnerA, "pending");
      // The school cannot accept for the store.
      const refused = await attempt(tx, (sp) => as(sp, w.admin, (e) => changePartnershipSql(e, partnership, "school", decide("active"))).catch((e: unknown) => e));
      expect(refused).toBeInstanceOf(Error);
      expect(await as(tx, w.ownerA, (e) => changePartnershipSql(e, partnership, "partner", decide("active")))).toEqual({ from: "pending", to: "active" });
      expect(await as(tx, w.admin, (e) => changePartnershipSql(e, partnership, "school", decide("paused")))).toEqual({ from: "active", to: "paused" });
      // The store cannot resume what the school paused.
      const noResume = await attempt(tx, (sp) => as(sp, w.ownerA, (e) => changePartnershipSql(e, partnership, "partner", decide("active"))).catch((e: unknown) => e));
      expect(noResume).toBeInstanceOf(Error);
      expect(await as(tx, w.admin, (e) => changePartnershipSql(e, partnership, "school", decide("active")))).toEqual({ from: "paused", to: "active" });
      expect(await as(tx, w.admin, (e) => changePartnershipSql(e, partnership, "school", decide("ended")))).toEqual({ from: "active", to: "ended" });
      const [row] = await tx`select status::text as status, started_at is not null as started, ended_at is not null as ended from app.partnerships where id = ${partnership}`;
      expect(row).toEqual({ status: "ended", started: true, ended: true });
    }));

  it("another school or another store cannot see the parceria at all", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const partnership = await createPartnership(tx, w.school, w.partnerA, "active");
      expect(await as(tx, w.ownerB, (e) => changePartnershipSql(e, partnership, "partner", decide("paused")))).toBe("not_found");
      expect(await as(tx, w.admin, (e) => changePartnershipSql(e, randomUUID(), "school", decide("paused")))).toBe("not_found");
    }));
});

describe("inviting a store (US6.1, V04, D102)", () => {
  const coordinator = (w: { admin: string; school: string }): SchoolCoordinator => ({ accountId: w.admin, requestIp: null, schoolId: w.school, isCoordinator: true });

  it("a new store is created ACTIVE with its owner role, an active parceria and an invite in the outbox", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const owner = users[4]!;
      await createAccount(tx, owner, "invited");
      const email = `novo-${owner.slice(0, 8)}@loja.test`;
      const result = await insertStoreWithOwner(executorFor(tx), { tradeName: "Cantina Nova", ownerEmail: email, categoryId: "alimentacao" }, { accountId: owner, isNew: false, needsInvite: true }, coordinator(w));
      expect(result).toBe("ok");
      const [partner] = await tx`select p.id, p.status::text as status from app.partners p join app.role_assignments ra on ra.partner_id = p.id where ra.account_id = ${owner} and ra.role = 'partner_owner'`;
      expect(partner!.status).toBe("active");
      const [ps] = await tx`select status::text as status, invited_by from app.partnerships where partner_id = ${partner!.id} and school_id = ${w.school}`;
      expect(ps).toEqual({ status: "active", invited_by: w.admin });
      expect((await tx`select 1 from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${owner}`)).toHaveLength(1);
      expect((await tx`select 1 from app.audit_logs where action = 'partner.invite' and school_id = ${w.school}`)).toHaveLength(1);
    }));

  it("D175: an owner whose account is active gets the store only after accepting; until then the store is not created twice", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const owner = users[4]!;
      await createAccount(tx, owner);
      const exec = executorFor(tx);
      await tx`select set_config('request.jwt.claim.sub', ${w.admin}, true)`;
      expect(await insertStoreWithOwner(exec, { tradeName: "Cantina Convite", ownerEmail: "convite@loja.test", categoryId: "alimentacao" }, { accountId: owner, isNew: false, needsInvite: false }, coordinator(w))).toBe("ok");
      const roles = () => tx`select partner_id from app.role_assignments where account_id = ${owner} and status = 'active'`;
      expect(await roles()).toHaveLength(0);
      const [invitation] = await tx<{ id: string; partner_id: string }[]>`select id, partner_id from app.role_invitations where account_id = ${owner} and role = 'partner_owner' and status = 'pending' and invited_by = ${w.admin}`;
      expect(await tx`select 1 from app.outbox where payload->>'kind' = 'role_invitation' and payload->'data'->>'invitationId' = ${invitation!.id}`).toHaveLength(1);
      const [account] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${owner}`;
      expect(await ownerLookupSql(exec, account!.email)).toMatchObject({ accountId: owner, partnerIds: [invitation!.partner_id], otherRoles: false });
      await tx`select set_config('request.jwt.claim.sub', ${owner}, true)`;
      expect(await acceptRoleInvitationSql(exec, invitation!.id, owner)).toBe("ok");
      expect(await roles()).toEqual([{ partner_id: invitation!.partner_id }]);
    }));

  it("an unknown category creates nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const owner = w.staffUser;
      const before = (await tx`select count(*)::int as n from app.partners`)[0]!.n;
      const result = await attempt(tx, (sp) =>
        insertStoreWithOwner(executorFor(sp), { tradeName: "X Loja", ownerEmail: "x@loja.test", categoryId: "nao_existe" }, { accountId: owner, isNew: false, needsInvite: false }, coordinator(w)),
      );
      expect(result).toBe("category_not_found");
      expect((await tx`select count(*)::int as n from app.partners`)[0]!.n).toBe(before);
    }));

  it("an existing store gets a PENDING parceria it must accept; repeating changes nothing; an ended one is reopened; a blocked store is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const exec = executorFor(tx);
      expect(await inviteExistingStoreSql(exec, w.partnerA, coordinator(w))).toBe("ok");
      const status = async () => (await tx`select status::text as status from app.partnerships where school_id = ${w.school} and partner_id = ${w.partnerA}`)[0]?.status;
      expect(await status()).toBe("pending");
      expect(await inviteExistingStoreSql(exec, w.partnerA, coordinator(w))).toBe("unchanged");

      await tx`update app.partnerships set status = 'ended' where school_id = ${w.school} and partner_id = ${w.partnerA}`;
      expect(await inviteExistingStoreSql(exec, w.partnerA, coordinator(w))).toBe("ok");
      expect(await status()).toBe("pending");

      await tx`select set_config('app.partner_status_change', 'allowed', true)`;
      await tx`update app.partners set status = 'blocked' where id = ${w.partnerB}`;
      expect(await inviteExistingStoreSql(exec, w.partnerB, coordinator(w))).toBe("partner_unavailable");
    }));
});
