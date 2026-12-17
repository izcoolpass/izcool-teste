import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminMembersQuery, institutionMembersQuery, listMembersQuery, MEMBER_KINDS } from "@/modules/membership/domain/member";
import { adminSchoolMembers } from "@/modules/membership/infrastructure/admin-member-queries";
import { cpfProtector } from "@/modules/membership/infrastructure/cpf-crypto";
import { listMembers } from "@/modules/membership/infrastructure/member-queries";
import { networkSchoolDetail, networkSchools } from "@/modules/tenancy/infrastructure/network-queries";
import { inviteStatuses } from "@/modules/tenancy/infrastructure/privileged-school-store";
import { parseCpf } from "@/shared/domain/cpf";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createNetwork, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/**
 * The screen reads that were rewritten to scale with school size (performance plan, step 4), run
 * through the REAL app code. They open their own transactions, so the fixtures are committed and
 * removed in `afterAll`.
 */
let w: { networkAdmin: string; staff: string; member: string; network: string; schoolA: string; schoolB: string; outside: string; names: string[] };

beforeAll(async () => {
  const users = await testUserIds();
  const [networkAdmin, staff, member] = [users[6]!, users[7]!, users[8]!];
  w = await sql.begin(async (tx) => {
    for (const id of [networkAdmin, staff, member]) await createAccount(tx, id);
    const network = await createNetwork(tx);
    const schoolA = await createSchool(tx, { networkId: network });
    const schoolB = await createSchool(tx, { networkId: network });
    const outside = await createSchool(tx);
    await assignRole(tx, networkAdmin, "network_admin", { networkId: network });
    await assignRole(tx, staff, "school_admin", { schoolId: schoolA });
    const names: string[] = [];
    for (let i = 0; i < 25; i++) {
      const m = await createMember(tx, schoolA, { status: i < 3 ? "suspended" : "active" });
      await tx`insert into app.student_details (member_id, school_id, course, class_group) values (${m.id}, ${schoolA}, 'Médio', ${`${i % 3 + 1}º A`})`;
      names.push((await tx`select full_name from app.members where id = ${m.id}`)[0]!.full_name as string);
    }
    await createMember(tx, schoolA, { kind: "employee" });
    for (let i = 0; i < 4; i++) await createMember(tx, schoolB);
    await createMember(tx, outside);
    await tx`insert into app.outbox (topic, payload, status) values
      ('auth.invite', ${JSON.stringify({ account_id: staff, n: 1 })}::text::jsonb, 'failed'),
      ('auth.invite', ${JSON.stringify({ account_id: staff, n: 2 })}::text::jsonb, 'sent')`;
    return { networkAdmin, staff, member, network, schoolA, schoolB, outside, names };
  });
});

afterAll(async () => {
  if (w) {
    const schools = [w.schoolA, w.schoolB, w.outside];
    await sql`delete from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.staff}`;
    await sql`delete from app.role_assignments where account_id in ${sql([w.networkAdmin, w.staff])}`;
    await sql`delete from app.members where school_id in ${sql(schools)}`;
    await sql`delete from app.school_settings where school_id in ${sql(schools)}`;
    await sql`delete from app.schools where id in ${sql(schools)}`;
    await sql`delete from app.networks where id = ${w.network}`;
    await sql`delete from app.accounts where id in ${sql([w.networkAdmin, w.staff, w.member])}`;
  }
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

describe("listMembers picks the page first, then joins details for that page only", () => {
  const list = (q: Record<string, string>) => listMembers({ accountId: w.staff }, w.schoolA, ["student"], listMembersQuery.parse(q), false);

  it("pages in name order with the full total and the school's counters", async () => {
    const sorted = [...w.names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const [first, second] = await Promise.all([list({}), list({ page: "2" })]);
    expect(first.total).toBe(25);
    expect(first.rows).toHaveLength(20);
    expect(second.rows).toHaveLength(5);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(25);
    expect(first.rows[0]?.detail).toMatch(/^Médio · \dº A$/);
    expect(first.rows.every((r) => r.photo === "missing" && /\*/.test(r.cpfMasked))).toBe(true);
    expect(first.counts).toMatchObject({ student: { all: 25, active: 22 }, employee: { all: 1, active: 1 }, dependent: { all: 0 }, schoolActive: 23 });
    // Same order as the database's collation would give for these ASCII names.
    expect([...first.rows, ...second.rows].map((r) => r.fullName)).toEqual(sorted);
  });

  it("filters before paging", async () => {
    const suspended = await list({ status: "suspended" });
    expect(suspended.total).toBe(3);
    expect(suspended.rows.every((r) => r.status === "suspended")).toBe(true);
    const one = await list({ q: w.names[5]! });
    expect(one.rows.map((r) => r.fullName)).toEqual([w.names[5]]);
    expect(one.total).toBe(1);
    expect((await list({ page: "9" })).rows).toEqual([]);
  });

  it("sorts by a column both ways, ties broken by name", async () => {
    const byClass = (await list({ ordem: "detalhe" })).rows.map((r) => r.detail);
    expect(byClass).toEqual([...byClass].sort());
    expect(byClass[0]).toBe("Médio · 1º A");
    const desc = await list({ ordem: "detalhe", sentido: "desc" });
    expect(desc.rows[0]?.detail).toBe("Médio · 3º A");
    const threeA = desc.rows.filter((r) => r.detail === "Médio · 3º A").map((r) => r.fullName);
    expect(threeA).toEqual([...threeA].sort());
    const byCode = (await list({ ordem: "carteirinha", sentido: "desc" })).rows.map((r) => r.memberCode);
    expect(byCode).toEqual([...byCode].sort().reverse());
    // An unknown sort key is the default order, not an error.
    expect((await list({ ordem: "cpf_digest" })).rows.map((r) => r.id)).toEqual((await list({})).rows.map((r) => r.id));
  });

  it("searches the class group too, and keeps the CPF-digest path", async () => {
    const twoA = await list({ q: "2º A" });
    expect(twoA.total).toBe(8);
    expect(twoA.rows.every((r) => r.detail === "Médio · 2º A")).toBe(true);
    const [m] = await sql<{ id: string; cpf_digest: string }[]>`select id, cpf_digest from app.members where school_id = ${w.schoolA} and full_name = ${w.names[0]!}`;
    await sql`update app.members set cpf_digest = ${cpfProtector.digest(parseCpf("52998224725")!)} where id = ${m!.id}`;
    try {
      const byCpf = await listMembers({ accountId: w.staff }, w.schoolA, ["student"], listMembersQuery.parse({ q: "529.982.247-25" }), true);
      expect(byCpf.rows.map((r) => r.id)).toEqual([m!.id]);
      // Without the CPF-probe budget the digest is not searched.
      expect((await listMembers({ accountId: w.staff }, w.schoolA, ["student"], listMembersQuery.parse({ q: "529.982.247-25" }), false)).total).toBe(0);
    } finally {
      await sql`update app.members set cpf_digest = ${m!.cpf_digest} where id = ${m!.id}`;
    }
  });

  it("filters by photo state and access, combined with status and paging", async () => {
    const [target, other] = await sql<{ id: string }[]>`select id from app.members where school_id = ${w.schoolA} and kind = 'student' and status = 'active' order by full_name limit 2`;
    const [photo] = await sql<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${target!.id}, ${w.schoolA}, ${`${target!.id}/${randomUUID()}.webp`}) returning id`;
    // Fixture only: the photo guard lets just the member submit; `set local` keeps triggers off for this one transaction.
    await sql.begin(async (t) => {
      await t`set local session_replication_role = replica`;
      await t`update app.member_photos set status = 'pending', submitted_at = now() where id = ${photo!.id}`;
    });
    await sql`update app.members set account_id = ${w.member} where id = ${other!.id}`;
    try {
      const pending = await list({ foto: "pendente" });
      expect(pending.rows.map((r) => [r.id, r.photo])).toEqual([[target!.id, "pending"]]);
      expect((await list({ foto: "ausente" })).total).toBe(24);
      expect((await list({ foto: "pendente", status: "suspended" })).total).toBe(0);
      const byPhoto = await list({ ordem: "foto", sentido: "desc" });
      expect(byPhoto.rows[0]?.id).toBe(target!.id);

      const activated = await list({ acesso: "ativado" });
      expect(activated.rows.map((r) => r.id)).toEqual([other!.id]);
      expect(activated.rows[0]?.activated).toBe(true);
      const notActivated = await list({ acesso: "nao_ativado", page: "2" });
      expect(notActivated.total).toBe(24);
      expect(notActivated.rows).toHaveLength(4);
      expect((await list({ ordem: "acesso", sentido: "desc" })).rows[0]?.id).toBe(other!.id);
      // The counters ignore the list filters.
      expect(activated.counts.student).toEqual({ all: 25, active: 22, activated: 1 });
    } finally {
      await sql`delete from app.member_photos where id = ${photo!.id}`;
      await sql`update app.members set account_id = null where id = ${other!.id}`;
    }
  });

  it("D171: lists every kind together; a dependent only once approved, under the holder's name, outside the plan limit", async () => {
    const all = (q: Record<string, string> = {}) => listMembers({ accountId: w.staff }, w.schoolA, MEMBER_KINDS, institutionMembersQuery.parse(q), false);
    const [holder] = await sql<{ id: string; full_name: string }[]>`select id, full_name from app.members where school_id = ${w.schoolA} and kind = 'student' and status = 'active' order by full_name limit 1`;
    const dep = await sql.begin((tx) => createMember(tx, w.schoolA, { kind: "dependent" }));
    const setLink = (status: string) => sql.begin(async (tx) => {
      // Fixture only: the link's guards are covered by the dependents tests.
      await tx`set local session_replication_role = replica`;
      await tx`update app.dependent_links set status = ${status}::app.dependent_status, decided_at = now() where member_id = ${dep.id}`;
    });
    const [slot] = await sql<{ id: string }[]>`select id from app.dependent_slots where holder_member_id = ${holder!.id} order by slot_index limit 1`;
    await sql`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${w.schoolA}, ${slot!.id}, ${holder!.id}, 'filho')`;
    try {
      const waiting = await all();
      expect(waiting.total).toBe(26);
      expect(waiting.counts.dependent.all).toBe(0);
      await setLink("approved");
      const listed = await all();
      expect(listed.total).toBe(27);
      expect(listed.counts.dependent.all).toBe(1);
      expect(listed.counts.schoolActive).toBe(23);
      const byHolder = await all({ q: holder!.full_name });
      expect(byHolder.rows.find((r) => r.kind === "dependent")).toMatchObject({ id: dep.id, detail: `Dependente de ${holder!.full_name}` });
      await setLink("removed");
      expect((await all()).total).toBe(26);
    } finally {
      await sql`delete from app.members where id = ${dep.id}`;
    }
  });

  it("the admin list takes the same search, filters and sort", async () => {
    const admin = (q: Record<string, string>) => adminSchoolMembers({ accountId: w.staff }, w.schoolA, adminMembersQuery.parse(q));
    expect((await admin({ q: "3º A" })).total).toBe(8);
    expect((await admin({ acesso: "nao_ativado" })).total).toBe(26);
    const desc = (await admin({ ordem: "nome", sentido: "desc" })).rows.map((r) => r.fullName);
    expect(desc).toEqual([...desc].sort().reverse());
  });

  it("the admin list filters by kind and pages by the chosen size", async () => {
    const admin = (q: Record<string, string>) => adminSchoolMembers({ accountId: w.staff }, w.schoolA, adminMembersQuery.parse(q));
    expect((await admin({ tipo: "employee" })).rows.map((r) => r.kind)).toEqual(["employee"]);
    expect((await admin({})).rows).toHaveLength(25);
    expect((await admin({ page: "2" })).rows).toHaveLength(1);
    expect((await admin({ por: "50" })).rows).toHaveLength(26);
  });

  it("staff of another school sees nothing of it, even asking for it by id", async () => {
    const outsider = await listMembers({ accountId: w.staff }, w.schoolB, ["student"], listMembersQuery.parse({}), false);
    expect(outsider).toMatchObject({ rows: [], total: 0 });
  });
});

describe("networkSchools aggregates per school in one pass", () => {
  it("lists only the network's schools with their totals", async () => {
    const { schools } = await networkSchools({ accountId: w.networkAdmin });
    const ours = schools.filter((s) => [w.schoolA, w.schoolB].includes(s.id));
    expect(schools.some((s) => s.id === w.outside)).toBe(false);
    expect(ours.find((s) => s.id === w.schoolA)).toMatchObject({ members: 23, activated: 0, redemptions: 0, savings: "0", photosPending: 0 });
    expect(ours.find((s) => s.id === w.schoolB)).toMatchObject({ members: 4 });
  });

  it("counts pending photos waiting 48 h+ since submission as stale, and gives the unit's age", async () => {
    // Through the real flow: the member's draft, submitted by the member, then aged by the owner.
    const [m] = await sql<{ id: string }[]>`update app.members set account_id = ${w.member} where id = (
      select id from app.members where school_id = ${w.schoolB} and kind = 'student' limit 1) returning id`;
    const [p] = await sql<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path)
              values (${m!.id}, ${w.schoolB}, ${`${m!.id}/${randomUUID()}.webp`}) returning id`;
    try {
      await sql.begin(async (tx) => {
        await asUser(tx, w.member, (s) => s`update app.member_photos set status = 'pending' where id = ${p!.id}`);
      });
      await sql`update app.member_photos set submitted_at = now() - interval '49 hours' where id = ${p!.id}`;
      const { schools } = await networkSchools({ accountId: w.networkAdmin });
      expect(schools.find((s) => s.id === w.schoolB)).toMatchObject({ photosPending: 1, stalePhotos: 1, ageDays: 0 });
      expect(schools.find((s) => s.id === w.schoolA)).toMatchObject({ photosPending: 0, stalePhotos: 0 });
    } finally {
      await sql`delete from app.member_photos where school_id = ${w.schoolB}`;
      await sql`update app.members set account_id = null where id = ${m!.id}`;
    }
  });
});

describe("network period (D94)", () => {
  it("counts validations and savings inside the period only", async () => {
    const [m] = await sql<{ id: string }[]>`select id from app.members where school_id = ${w.schoolB} limit 1`;
    const partner = await createPartner(sql as unknown as Tx);
    const partnership = await createPartnership(sql as unknown as Tx, w.schoolB, partner);
    const benefit = await createBenefit(sql as unknown as Tx, partnership, w.schoolB, partner);
    const staffId = await createStaff(sql as unknown as Tx, partner);
    try {
      for (const daysAgo of [1, 12]) {
        const [r] = await sql<{ id: string }[]>`
          insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount)
          values (${w.schoolB}, ${partner}, ${benefit}, ${m!.id}, ${staffId}, 'cpf', 'approved', true, 10) returning id`;
        await sql`update app.redemptions set created_at = now() - make_interval(days => ${daysAgo}) where id = ${r!.id}`;
      }
      const week = await networkSchools({ accountId: w.networkAdmin }, "7d");
      const month = await networkSchools({ accountId: w.networkAdmin }, "30d");
      expect(week.schools.find((s) => s.id === w.schoolB)).toMatchObject({ redemptions: 1, savings: "10.00" });
      expect(month.schools.find((s) => s.id === w.schoolB)).toMatchObject({ redemptions: 2, savings: "20.00" });
    } finally {
      await sql`delete from app.redemptions where school_id = ${w.schoolB}`;
      await sql`delete from app.benefits where id = ${benefit}`;
      await sql`delete from app.partner_staff where id = ${staffId}`;
      await sql`delete from app.partnerships where id = ${partnership}`;
      await sql`delete from app.partners where id = ${partner}`;
    }
  });

  it("every period runs, and the detail follows the same period", async () => {
    for (const period of ["7d", "30d", "90d", "mes"] as const) {
      const { schools } = await networkSchools({ accountId: w.networkAdmin }, period);
      expect(schools.find((s) => s.id === w.schoolA)).toMatchObject({ members: 23, redemptions: 0, savings: "0" });
      expect(await networkSchoolDetail({ accountId: w.networkAdmin }, w.schoolA, period)).toMatchObject({ redemptions: 0 });
    }
  });
});

describe("lojas parceiras on the network panel (D96)", () => {
  it("lists the unit's parcerias with state, active benefícios and use, the top benefícios and the network's stores", async () => {
    const [m] = await sql<{ id: string }[]>`select id from app.members where school_id = ${w.schoolA} limit 1`;
    const tx = sql as unknown as Tx;
    const [used, waiting, elsewhere] = [await createPartner(tx), await createPartner(tx), await createPartner(tx)];
    const usedA = await createPartnership(tx, w.schoolA, used);
    const usedB = await createPartnership(tx, w.schoolB, used);
    await createPartnership(tx, w.schoolA, waiting, "pending");
    await createPartnership(tx, w.outside, elsewhere);
    const benefit = await createBenefit(tx, usedA, w.schoolA, used);
    await createBenefit(tx, usedB, w.schoolB, used);
    const staffId = await createStaff(tx, used);
    try {
      await sql`insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, saved_amount)
                values (${w.schoolA}, ${used}, ${benefit}, ${m!.id}, ${staffId}, 'cpf', 'approved', true, 7.5)`;
      const unit = await networkSchoolDetail({ accountId: w.networkAdmin }, w.schoolA, "30d");
      expect(unit?.activePartners).toBe(1);
      expect(unit?.partners).toEqual([
        expect.objectContaining({ partnerId: used, state: "active", activeBenefits: 1, redemptions: 1, savings: "7.50" }),
        expect.objectContaining({ partnerId: waiting, state: "waiting_store", activeBenefits: 0, redemptions: 0 }),
      ]);
      expect(unit?.topBenefits).toEqual([expect.objectContaining({ benefitId: benefit, redemptions: 1, savings: "7.50" })]);

      const { partners } = await networkSchools({ accountId: w.networkAdmin }, "30d");
      expect(partners.find((p) => p.partnerId === used)).toMatchObject({ units: 2, redemptions: 1 });
      // Pending parcerias and stores of schools outside the network are not the network's.
      expect(partners.some((p) => p.partnerId === waiting || p.partnerId === elsewhere)).toBe(false);
    } finally {
      await sql`delete from app.redemptions where partner_id = ${used}`;
      await sql`delete from app.benefits where partner_id in ${sql([used, waiting, elsewhere])}`;
      await sql`delete from app.partner_staff where partner_id = ${used}`;
      await sql`delete from app.partnerships where partner_id in ${sql([used, waiting, elsewhere])}`;
      await sql`delete from app.partners where id in ${sql([used, waiting, elsewhere])}`;
    }
  });
});

describe("networkSchoolDetail: one unit of the network, with its contacts (D94)", () => {
  it("returns counters split by kind, plan, network and the active staff", async () => {
    const unit = await networkSchoolDetail({ accountId: w.networkAdmin }, w.schoolA);
    expect(unit).toMatchObject({ id: w.schoolA, members: 23, students: 22, employees: 1, planName: expect.any(String), networkName: expect.stringMatching(/^Rede /) });
    expect(unit?.staff).toEqual([expect.objectContaining({ accountId: w.staff, role: "school_admin", accountStatus: "active", email: expect.stringContaining("@") })]);
  });

  it("is null for a school outside the viewer's networks, and for staff of the unit itself", async () => {
    expect(await networkSchoolDetail({ accountId: w.networkAdmin }, w.outside)).toBeNull();
    // The coordinator reads its own school, but is not the network: the network panel stays closed.
    expect(await networkSchoolDetail({ accountId: w.staff }, w.schoolA)).toBeNull();
  });

  it("network_school_staff refuses anyone who does not administer the school's network", async () => {
    await withRollback(async (tx) => {
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.staff, (s) => s`select * from app.network_school_staff(${w.schoolA}::uuid)`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.networkAdmin, (s) => s`select * from app.network_school_staff(${w.outside}::uuid)`)), PERMISSION_DENIED);
      const rows = await asUser(tx, w.networkAdmin, (s) => s`select * from app.network_school_staff(${w.schoolA}::uuid)`);
      expect(Object.keys(rows[0]!).sort()).toEqual(["account_id", "account_status", "email", "full_name", "role"]);
    });
  });
});

describe("inviteStatuses uses the invite index (migration 0021)", () => {
  it("returns the latest invite per account", async () => {
    expect(await inviteStatuses([w.staff])).toEqual([expect.objectContaining({ accountId: w.staff, status: "sent" })]);
  });

  it("the partial index exists and serves the lookup", async () => {
    const plan = await sql.begin(async (tx) => {
      await tx`set local enable_seqscan = off`;
      return tx.unsafe(`explain select status from app.outbox where topic = 'auth.invite' and payload->>'account_id' in ('${w.staff}') order by payload->>'account_id', id desc`);
    });
    expect(plan.map((r) => r["QUERY PLAN"]).join("\n")).toContain("outbox_invite_account_idx");
  });
});
