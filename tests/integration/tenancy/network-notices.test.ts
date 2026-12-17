import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { queueNetworkSummariesSql } from "@/modules/statistics/infrastructure/network-summary-sql";
import { notifyNetworkCapacitySql } from "@/modules/tenancy/infrastructure/network-capacity-sql";
import { listNetworkOverview, unitHealthRows } from "@/modules/tenancy/infrastructure/network-overview-queries";
import { networkFigures } from "@/modules/tenancy/domain/network-health";
import { sql as sqlTag } from "drizzle-orm";
import { testUserIds } from "../support/auth-users";
import { counterWorld, executorFor, offer } from "../support/counter";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createSchool } from "../support/fixtures";

/**
 * D181 - what a super admin reads about networks, and the notices a network administrator can switch off. The
 * fixtures that only ever read run in the rolled-back transaction; the super admin's list opens its own
 * session transaction, so its fixtures are committed and removed afterwards (run this file alone, one run at a time).
 */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const MONTH = { month: "2026-11", label: "novembro de 2026" };

/** Two networks, one administrator per account state, one unit in the first. */
async function world(tx: Tx) {
  const [on, off, other, suspended] = users as [string, string, string, string];
  for (const id of [on, off, other]) await createAccount(tx, id);
  await createAccount(tx, suspended, "suspended");
  const net = await createNetwork(tx);
  const net2 = await createNetwork(tx);
  await assignRole(tx, on, "network_admin", { networkId: net });
  await assignRole(tx, off, "network_admin", { networkId: net });
  await assignRole(tx, suspended, "network_admin", { networkId: net });
  await assignRole(tx, other, "network_admin", { networkId: net2 });
  await tx`insert into app.network_notice_prefs (account_id, network_id, unit_status, capacity, monthly_summary) values (${off}, ${net}, false, false, false)`;
  const school = await createSchool(tx, { networkId: net, limit: 10 });
  return { on, off, other, suspended, net, net2, school };
}

const told = async (tx: Tx, account: string, kind: string) =>
  tx<{ title: string; body: string; deep_link: string | null }[]>`select title, body, deep_link from app.notifications where account_id = ${account} and kind = ${kind}::app.notification_kind order by created_at, id`;

async function students(tx: Tx, school: string, count: number) {
  const made = [];
  for (let i = 0; i < count; i++) made.push(await createMember(tx, school));
  return made;
}

describe("a unit of a network changes status (D181)", () => {
  it("tells the administrators whose switch is on, and nobody else", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const name = (await tx<{ name: string }[]>`select name from app.schools where id = ${w.school}`)[0]!.name;
      await tx`update app.schools set status = 'suspended' where id = ${w.school}`;
      const first = await told(tx, w.on, "network_unit_status");
      expect(first).toHaveLength(1);
      expect(first[0]).toMatchObject({ title: `Instituição pausada: ${name}`, deep_link: `/rede/unidades/${w.school}` });
      expect(first[0]!.body).toMatch(/\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
      expect(await told(tx, w.off, "network_unit_status")).toHaveLength(0); // switch off
      expect(await told(tx, w.other, "network_unit_status")).toHaveLength(0); // other network
      expect(await told(tx, w.suspended, "network_unit_status")).toHaveLength(0); // not an active account

      await tx`update app.schools set status = 'active' where id = ${w.school}`;
      await tx`update app.schools set status = 'cancelled' where id = ${w.school}`;
      expect((await told(tx, w.on, "network_unit_status")).map((n) => n.title).sort()).toEqual([`Instituição encerrada: ${name}`, `Instituição pausada: ${name}`, `Instituição reativada: ${name}`]);
    }));

  it("says nothing for a school without a network, a suspended network, or a change that is not one of the three", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const free = await createSchool(tx, { networkId: null });
      await tx`update app.schools set status = 'suspended' where id = ${free}`;
      await tx`update app.schools set status = 'trial' where id = ${w.school}`; // active -> trial
      expect(await told(tx, w.on, "network_unit_status")).toHaveLength(0);
      await tx`update app.networks set status = 'suspended' where id = ${w.net}`;
      await tx`update app.schools set status = 'suspended' where id = ${w.school}`;
      expect(await told(tx, w.on, "network_unit_status")).toHaveLength(0);
    }));

  it("never carries a person's name", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [member] = await students(tx, w.school, 1);
      const full_name = (await tx<{ full_name: string }[]>`select full_name from app.members where id = ${member!.id}`)[0]!.full_name;
      await tx`update app.schools set status = 'suspended' where id = ${w.school}`;
      await notifyNetworkCapacitySql(executorFor(tx));
      await queueNetworkSummariesSql(executorFor(tx), MONTH);
      const all = await tx<{ title: string; body: string }[]>`select title, body from app.notifications where account_id in (${w.on}, ${w.off}, ${w.other}) and kind::text like 'network_%'`;
      expect(all.length).toBeGreaterThan(0);
      expect(all.some((n) => n.title.includes(full_name) || n.body.includes(full_name))).toBe(false);
    }));
});

describe("the daily capacity step (D181)", () => {
  const run = (tx: Tx) => notifyNetworkCapacitySql(executorFor(tx));

  it("notifies once, a second run adds nothing, and the text names the unit and the numbers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await students(tx, w.school, 9);
      await run(tx);
      await run(tx);
      const notices = await told(tx, w.on, "network_capacity");
      expect(notices).toHaveLength(1);
      expect(notices[0]!.body).toContain("usa 9 de 10 carteirinhas do plano");
      expect(notices[0]!.deep_link).toBe(`/rede/unidades/${w.school}`);
      expect(await told(tx, w.off, "network_capacity")).toHaveLength(0);
      expect(await told(tx, w.other, "network_capacity")).toHaveLength(0);
      expect(await tx`select 1 from app.network_capacity_notices where school_id = ${w.school}`).toHaveLength(1);
    }));

  it("dependents and suspended cards do not count; below the threshold nothing is sent", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await students(tx, w.school, 8);
      await createMember(tx, w.school, { kind: "dependent" });
      await createMember(tx, w.school, { status: "suspended" });
      await run(tx);
      expect(await told(tx, w.on, "network_capacity")).toHaveLength(0);
      expect(await tx`select 1 from app.network_capacity_notices where school_id = ${w.school}`).toHaveLength(0);
    }));

  it("drops the row when the unit falls below, and notifies again on the next crossing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const made = await students(tx, w.school, 9);
      await run(tx);
      await tx`update app.members set status = 'suspended' where id = ${made[0]!.id}`;
      await run(tx);
      expect(await tx`select 1 from app.network_capacity_notices where school_id = ${w.school}`).toHaveLength(0);
      await tx`update app.members set status = 'active' where id = ${made[0]!.id}`;
      await run(tx);
      expect(await told(tx, w.on, "network_capacity")).toHaveLength(2);
    }));

  it("a unit that changes network is told to the new network, and a closed unit loses its row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await students(tx, w.school, 9);
      await run(tx);
      await tx`update app.schools set network_id = ${w.net2} where id = ${w.school}`;
      await run(tx);
      expect(await told(tx, w.other, "network_capacity")).toHaveLength(1);
      expect(await told(tx, w.on, "network_capacity")).toHaveLength(1);
      expect((await tx`select network_id from app.network_capacity_notices where school_id = ${w.school}`)[0]).toEqual({ network_id: w.net2 });
      await tx`update app.schools set status = 'suspended' where id = ${w.school}`;
      await run(tx);
      expect(await tx`select 1 from app.network_capacity_notices where school_id = ${w.school}`).toHaveLength(0);
    }));
});

describe("the monthly summary (D181)", () => {
  async function used(tx: Tx, w: Awaited<ReturnType<typeof world>>) {
    const c = await counterWorld(tx);
    await tx`update app.schools set network_id = ${w.net} where id = ${c.school}`;
    const benefit = await offer(tx, c);
    const ana = await createMember(tx, c.school);
    await createMember(tx, c.school);
    const at = async (when: string, saved: string) =>
      tx`insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, member_kind, staff_id, method, status, saved_amount, photo_confirmed)
         values (${when}::timestamptz, ${c.school}, ${c.partner}, ${benefit}, ${ana.id}, 'student', ${c.ana.id}, 'member_code', 'approved', ${saved}, true)`;
    await at("2026-11-10T12:00:00-03:00", "10");
    await at("2026-11-20T12:00:00-03:00", "5.50");
    await at("2026-10-31T23:30:00-03:00", "99"); // October in São Paulo
    await at("2026-12-01T00:30:00-03:00", "99"); // December in São Paulo
  }

  it("is sent once per account and network, with the month's numbers, to active administrators whose switch is on", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await used(tx, w);
      const first = await queueNetworkSummariesSql(executorFor(tx), MONTH);
      const second = await queueNetworkSummariesSql(executorFor(tx), MONTH);
      expect(first).toBeGreaterThanOrEqual(1);
      expect(second).toBe(0);
      const mine = await told(tx, w.on, "network_monthly_summary");
      expect(mine).toHaveLength(1);
      const name = (await tx<{ name: string }[]>`select name from app.networks where id = ${w.net}`)[0]!.name;
      expect(mine[0]!.title).toBe(`Resumo de novembro de 2026: ${name}`);
      expect(mine[0]!.body).toContain("2 usos aprovados");
      expect(mine[0]!.body).toMatch(/R\$\s15,50/);
      expect(mine[0]!.body).toContain("2 membros ativos");
      expect(mine[0]!.deep_link).toBe("/rede/relatorio");
      expect(await told(tx, w.off, "network_monthly_summary")).toHaveLength(0);
      expect(await told(tx, w.suspended, "network_monthly_summary")).toHaveLength(0);
      expect(await told(tx, w.other, "network_monthly_summary")).toHaveLength(0); // a network without units
    }));

  it("a suspended network gets nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await used(tx, w);
      await tx`update app.networks set status = 'suspended' where id = ${w.net}`;
      await queueNetworkSummariesSql(executorFor(tx), MONTH);
      expect(await told(tx, w.on, "network_monthly_summary")).toHaveLength(0);
    }));
});

describe("the numbers the super admin reads (D181)", () => {
  it("counts cards as the limit does and feeds the alerts, per school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [m] = await students(tx, w.school, 9);
      await createMember(tx, w.school, { kind: "dependent" });
      await tx`set local session_replication_role = replica`;
      await tx`insert into app.member_photos (member_id, school_id, storage_path, status, is_current, submitted_at, created_at)
               values (${m!.id}, ${w.school}, ${`${m!.id}/${randomUUID()}.webp`}, 'pending', true, now() - interval '72 hours', now() - interval '72 hours')`;
      await tx`set local session_replication_role = origin`;
      const units = await unitHealthRows(executorFor(tx), sqlTag`network_id = ${w.net}::uuid`);
      expect(units).toHaveLength(1);
      expect(units[0]).toMatchObject({ id: w.school, members: 9, memberLimit: 10, stalePhotos: 1 });
      expect(networkFigures(units)).toEqual({ units: 1, members: 9, memberLimit: 10, problems: 1 });
    }));

  it("a session that is not the super admin's reads no school of another network", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const seen = await asUser(tx, w.other, (sp) => unitHealthRows(executorFor(sp), sqlTag`true`));
      expect(seen.some((u) => u.id === w.school)).toBe(false);
    }));
});

/** The list opens its own session transaction, so these fixtures are committed and removed afterwards. */
describe("listNetworkOverview (D181)", () => {
  let c: { superAdmin: string; active: string; invited: string; netA: string; netB: string; schoolA: string; schoolB: string; email: string };
  beforeAll(async () => {
    const [superAdmin, active, invited] = [users[9]!, users[8]!, users[7]!];
    c = await sql.begin(async (tx) => {
      await createAccount(tx, superAdmin);
      await createAccount(tx, active);
      await createAccount(tx, invited, "invited");
      await assignRole(tx, superAdmin, "super_admin");
      const netA = await createNetwork(tx);
      const netB = await createNetwork(tx);
      await assignRole(tx, active, "network_admin", { networkId: netA });
      await assignRole(tx, invited, "network_admin", { networkId: netA });
      await tx`insert into app.role_invitations (account_id, role, network_id) values (${superAdmin}, 'network_admin', ${netA})`;
      const schoolA = await createSchool(tx, { networkId: netA, limit: 50 });
      const schoolB = await createSchool(tx, { networkId: netB, limit: 70 });
      await tx`update app.schools set status = 'suspended' where id = ${schoolB}`;
      const email = (await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${active}`)[0]!.email;
      return { superAdmin, active, invited, netA, netB, schoolA, schoolB, email };
    });
  });
  afterAll(async () => {
    await sql`delete from app.role_invitations where network_id in ${sql([c.netA, c.netB])}`;
    await sql`delete from app.role_assignments where account_id in ${sql([c.superAdmin, c.active, c.invited])}`;
    await sql`delete from app.school_settings where school_id in ${sql([c.schoolA, c.schoolB])}`;
    await sql`delete from app.schools where id in ${sql([c.schoolA, c.schoolB])}`;
    await sql`delete from app.networks where id in ${sql([c.netA, c.netB])}`;
    await sql`delete from app.accounts where id in ${sql([c.superAdmin, c.active, c.invited])}`;
  });

  it("gives the super admin both networks with administrators, pending invites, limits and the unit with a problem", async () => {
    const rows = await listNetworkOverview({ accountId: c.superAdmin });
    expect(rows.find((n) => n.id === c.netA)).toMatchObject({ units: 1, admins: 1, adminEmails: [c.email], pendingInvites: 2, members: 0, memberLimit: 50, problemUnits: 0 });
    expect(rows.find((n) => n.id === c.netB)).toMatchObject({ units: 1, admins: 0, adminEmails: [], pendingInvites: 0, memberLimit: 70, problemUnits: 1 });
  });

  it("gives a network administrator only its own network, and an account with no role nothing", async () => {
    expect((await listNetworkOverview({ accountId: c.active })).map((n) => n.id)).toEqual([c.netA]);
    expect(await listNetworkOverview({ accountId: c.invited })).toEqual([]);
  });
});

describe("network_notice_prefs and the markers (D181)", () => {
  it("a session writes and reads only its own row, for a network it administers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await asUser(tx, w.on, (sp) => sp`insert into app.network_notice_prefs (account_id, network_id, capacity) values (${w.on}, ${w.net}, false)`);
      await asUser(tx, w.on, (sp) => sp`update app.network_notice_prefs set monthly_summary = false, updated_at = now() where account_id = ${w.on} and network_id = ${w.net}`);
      const own = await asUser(tx, w.on, (sp) => sp`select capacity, monthly_summary from app.network_notice_prefs`);
      expect(own).toEqual([{ capacity: false, monthly_summary: false }]); // never the other administrator's row
      // The other administrator's row cannot be changed from here, nor a row made in its name.
      await asUser(tx, w.on, (sp) => sp`update app.network_notice_prefs set unit_status = true where account_id = ${w.off}`);
      expect((await tx`select unit_status from app.network_notice_prefs where account_id = ${w.off}`)[0]).toEqual({ unit_status: false });
      await expectPgError(asUser(tx, w.on, (sp) => sp`insert into app.network_notice_prefs (account_id, network_id) values (${w.other}, ${w.net})`), PERMISSION_DENIED);
    }));

  it("refuses a row for a network the account does not administer", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.on, (sp) => sp`insert into app.network_notice_prefs (account_id, network_id) values (${w.on}, ${w.net2})`), PERMISSION_DENIED);
    }));

  it("no session reads or writes the capacity or monthly markers", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.on, (sp) => sp`select * from app.network_capacity_notices`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.on, (sp) => sp`insert into app.network_capacity_notices (school_id, network_id) values (${w.school}, ${w.net})`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.on, (sp) => sp`select * from app.network_monthly_notices`), PERMISSION_DENIED);
    }));
});
