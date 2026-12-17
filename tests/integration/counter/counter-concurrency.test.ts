import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import type { ConfirmOutcome } from "@/modules/counter/application/ports";
import { confirmSql } from "@/modules/counter/infrastructure/counter-sql";
import { sql, type Tx } from "../support/db";
import { hex64 } from "../support/fixtures";
import { card, counterWorld, executorFor, offer, type CounterWorld } from "../support/counter";

/**
 * D104 — two attendants confirming at the same moment must not both take the last use. This needs
 * two real transactions, so the fixtures are COMMITTED and removed again in `finally`. The first two
 * tests write no audit row, so deleting the store afterwards cannot touch the audit chain; the
 * courtesy test at the end does, and says how it copes.
 */
afterAll(() => sql.end({ timeout: 2 }));

async function cleanup(w: CounterWorld) {
  await sql.begin(async (tx) => {
    await tx`delete from app.redemptions where partner_id = ${w.partner}`;
    await tx`delete from app.benefits where partner_id = ${w.partner}`;
    await tx`delete from app.members where school_id = ${w.school}`;
    await tx`delete from app.partner_staff where partner_id = ${w.partner}`;
    await tx`delete from app.partnerships where partner_id = ${w.partner}`;
    await tx`delete from app.partners where id = ${w.partner}`;
    await tx`delete from app.school_settings where school_id = ${w.school}`;
    await tx`delete from app.schools where id = ${w.school}`;
  });
}

const attempt = (w: CounterWorld, who: CounterWorld["ana"], memberId: string, benefitId: string) =>
  sql.begin((tx) => confirmSql(executorFor(tx), w.device, who, { memberId, benefitId, method: "member_code", photoChecked: true, purchaseCents: null, courtesy: false })) as Promise<ConfirmOutcome>;

it("the last use of a stock goes to exactly one of two simultaneous confirmations", async () => {
  let w: CounterWorld | undefined;
  try {
    const setup = await sql.begin(async (tx) => {
      const world = await counterWorld(tx);
      const a = await card(tx, world.school);
      const b = await card(tx, world.school);
      const pool = await offer(tx, world, { limitRule: "total_pool", maxRedemptions: 1 });
      return { world, a: a.id, b: b.id, pool };
    });
    w = setup.world;
    const outcomes = await Promise.all([attempt(w, w.ana, setup.a, setup.pool), attempt(w, w.bia, setup.b, setup.pool)]);
    expect(outcomes.filter((o) => "approved" in o && o.approved)).toHaveLength(1);
    expect(outcomes.filter((o) => "approved" in o && !o.approved && o.reason === "esgotado")).toHaveLength(1);
    const [row] = await sql`select (select count(*)::int from app.redemptions where benefit_id = ${setup.pool} and status = 'approved') as uses, (select redemptions_count from app.benefits where id = ${setup.pool}) as counted`;
    expect(row).toEqual({ uses: 1, counted: 1 });
  } finally {
    if (w) await cleanup(w);
  }
}, 60_000);

it("one person cannot use a once-a-day offer at two counters at the same moment", async () => {
  let w: CounterWorld | undefined;
  try {
    const setup = await sql.begin(async (tx) => {
      const world = await counterWorld(tx);
      const m = await card(tx, world.school);
      const b = await offer(tx, world, { limitRule: "per_day", limitQty: 1 });
      return { world, m: m.id, b };
    });
    w = setup.world;
    const outcomes = await Promise.all([attempt(w, w.ana, setup.m, setup.b), attempt(w, w.bia, setup.m, setup.b)]);
    expect(outcomes.filter((o) => "approved" in o && o.approved)).toHaveLength(1);
    expect(outcomes.filter((o) => "approved" in o && !o.approved && o.reason === "limite_atingido")).toHaveLength(1);
    expect((await sql`select count(*)::int as n from app.redemptions where benefit_id = ${setup.b} and status = 'approved'`)[0]!.n).toBe(1);
  } finally {
    if (w) await cleanup(w);
  }
}, 60_000);

/**
 * A courtesy writes an audit row, and the audit chain hashes the school and the store: deleting
 * them afterwards would break the chain. So this one test keeps a FIXED school and store across
 * runs and removes only what it created (cards, offers, uses); the chain stays valid.
 * Someone may pause or cancel that school or store in the test admin: then a new fixed world is made.
 */
const FIXED_STORE = "Loja fixa dos testes de concorrência (cortesia)";

async function fixedWorld(tx: Tx): Promise<CounterWorld> {
  const [found] = await tx<{ partner: string; school: string; partnership: string }[]>`
    select p.id as partner, ps.school_id as school, ps.id as partnership from app.partners p join app.partnerships ps on ps.partner_id = p.id join app.schools s on s.id = ps.school_id
     where p.trade_name = ${FIXED_STORE} and p.status = 'active' and ps.status = 'active' and s.status = 'active'
     order by p.created_at desc limit 1`;
  const world = found ?? (await (async () => {
    const created = await counterWorld(tx);
    await tx`update app.partners set trade_name = ${FIXED_STORE} where id = ${created.partner}`;
    return { partner: created.partner, school: created.school, partnership: created.partnership };
  })());
  const staff = async (name: string) => {
    const [row] = await tx<{ id: string }[]>`select id from app.partner_staff where partner_id = ${world.partner} and display_name = ${name}`;
    if (row) return { id: row.id, name, locationId: null };
    const [made] = await tx<{ id: string }[]>`insert into app.partner_staff (partner_id, display_name, pin_digest) values (${world.partner}, ${name}, ${hex64()}) returning id`;
    return { id: made!.id, name, locationId: null };
  };
  return { ...world, device: { accountId: randomUUID(), requestIp: null, partnerId: world.partner }, ana: await staff("Ana"), bia: await staff("Bia") };
}

async function cleanupUses(w: CounterWorld) {
  await sql.begin(async (tx) => {
    await tx`delete from app.redemptions where partner_id = ${w.partner}`;
    await tx`delete from app.benefits where partner_id = ${w.partner}`;
    await tx`delete from app.members where school_id = ${w.school}`;
  });
}

it("two simultaneous courtesies for one person: one is granted, the other answers 'courtesy used' cleanly and records nothing", async () => {
  let w: CounterWorld | undefined;
  try {
    const setup = await sql.begin(async (tx) => {
      const world = await fixedWorld(tx);
      const m = await card(tx, world.school, { status: "suspended" });
      // Two different offers, so the two confirmations do not queue on the same offer lock: only the member lock separates them.
      const first = await offer(tx, world, { title: "Primeira", limitRule: "unlimited" });
      const second = await offer(tx, world, { title: "Segunda", limitRule: "unlimited" });
      return { world, m: m.id, first, second };
    });
    w = setup.world;
    const courtesy = (who: CounterWorld["ana"], benefitId: string) =>
      sql.begin((tx) => confirmSql(executorFor(tx), w!.device, who, { memberId: setup.m, benefitId, method: "member_code", photoChecked: true, purchaseCents: null, courtesy: true })) as Promise<ConfirmOutcome>;
    const outcomes = await Promise.all([courtesy(w.ana, setup.first), courtesy(w.bia, setup.second)]);
    expect(outcomes.filter((o) => "approved" in o && o.approved && o.courtesy)).toHaveLength(1);
    expect(outcomes.filter((o) => "rejected" in o && o.rejected === "courtesy_used")).toHaveLength(1);
    const [row] = await sql`select (select count(*)::int from app.redemptions where member_id = ${setup.m}) as uses,
                                   (select count(*)::int from app.courtesy_grants where member_id = ${setup.m}) as grants,
                                   (select coalesce(sum(redemptions_count), 0)::int from app.benefits where id in (${setup.first}, ${setup.second})) as counted`;
    expect(row).toEqual({ uses: 1, grants: 1, counted: 1 });
  } finally {
    if (w) await cleanupUses(w);
  }
}, 60_000);
