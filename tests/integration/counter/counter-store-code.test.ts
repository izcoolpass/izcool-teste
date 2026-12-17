import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RateCheck } from "@/modules/security";
import { startShift } from "@/modules/counter/application/counter";
import { enrollWithCode, openLink } from "@/modules/counter/application/link";
import type { DeviceActor, LinkDeps } from "@/modules/counter/application/ports";
import { linkRefusalOf } from "@/modules/counter/domain/link-refusal";
import { attendantByPinSql, attendantSql } from "@/modules/counter/infrastructure/counter-sql";
import { deviceByTokenDigestSql, enrollSql, linkByCodeSql } from "@/modules/counter/infrastructure/link-sql";
import { setStoreCodeSql, storeCodeStatusSql } from "@/modules/counter/infrastructure/store-code-sql";
import { createLinkSql, rotateLinkSql } from "@/modules/partners/infrastructure/counter-link-sql";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createStaff, hex64 } from "../support/fixtures";

/** D159 — one activation code per store (migration 20261211000100). Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

/** The TEST database keeps history: a link code (10 chars of a-km-np-z2-9) must be unique per call. */
const linkCode = () => Array.from({ length: 10 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");

const setPartnerStatus = async (tx: Tx, partner: string, status: "active" | "paused") => {
  await tx`select set_config('app.partner_status_change', 'allowed', true)`;
  await tx`update app.partners set status = ${status}::app.partner_status where id = ${partner}`;
};

async function world(tx: Tx) {
  const [ownerA, ownerB] = users as [string, string];
  for (const u of [ownerA, ownerB]) await createAccount(tx, u);
  const partnerA = await createPartner(tx);
  const partnerB = await createPartner(tx);
  await assignRole(tx, ownerA, "partner_owner", { partnerId: partnerA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: partnerB });
  const ana = await createStaff(tx, partnerA);
  const bia = await createStaff(tx, partnerA);
  const ex = executorFor(tx);
  const asOwner = <T>(account: string, work: (e: ReturnType<typeof executorFor>) => Promise<T>) => asUser(tx, account, (sp) => work(executorFor(sp)));
  const codeA = linkCode();
  const codeB = linkCode();
  const linkA = await asOwner(ownerA, (e) => createLinkSql(e, partnerA, ownerA, codeA));
  const linkB = await asOwner(ownerB, (e) => createLinkSql(e, partnerB, ownerB, codeB));
  if (linkA === "exists" || linkB === "exists") throw new Error("unexpected");
  const found = await linkByCodeSql(ex, codeA);
  if (!found?.active) throw new Error("link A should open");
  return { tx, ex, ownerA, ownerB, partnerA, partnerB, ana, bia, codeA, codeB, linkA: linkA.id, linkB: linkB.id, context: found.link, asOwner };
}
type W = Awaited<ReturnType<typeof world>>;

/** The owner generates a code (digest only), as the app does. */
async function newCode(w: W, partner = w.partnerA, owner = w.ownerA) {
  const digest = hex64();
  const outcome = await setStoreCodeSql(w.ex, owner, partner, digest);
  if (outcome === "not_found") throw new Error("owner check failed");
  return { digest, ...outcome };
}

const enroll = (w: W, digest: string, deviceId: string | null = null, token = hex64()) =>
  enrollSql(w.ex, { link: w.context, digest, deviceId, newTokenDigest: token, label: "Chrome · Android", requestIp: null });

describe("the table holds only a digest, and no session reaches it", () => {
  it("sessions (the owner included) cannot read or write the store codes; the database checks the digest shape", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await newCode(w);
      for (const owner of [w.ownerA, w.ownerB]) {
        await expectPgError(attempt(tx, () => asUser(tx, owner, (s) => s`select partner_id from app.counter_store_codes`)), PERMISSION_DENIED);
        await expectPgError(attempt(tx, () => asUser(tx, owner, (s) => s`insert into app.counter_store_codes (partner_id, code_digest) values (${w.partnerB}, ${hex64()})`)), PERMISSION_DENIED);
        await expectPgError(attempt(tx, () => asUser(tx, owner, (s) => s`update app.counter_store_codes set code_digest = ${hex64()}`)), PERMISSION_DENIED);
      }
      await expectPgError(attempt(tx, (sp) => sp`insert into app.counter_store_codes (partner_id, code_digest) values (${w.partnerB}, 'not-hex')`), CHECK_VIOLATION);
    }));
});

describe("generating the store code (owner)", () => {
  it("only an active owner of THIS store sets it; the first time and each regeneration are audited without the digest", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await setStoreCodeSql(w.ex, w.ownerB, w.partnerA, hex64())).toBe("not_found");
      expect(await storeCodeStatusSql(w.ex, w.ownerB, w.partnerA)).toBe("not_found");
      expect(await storeCodeStatusSql(w.ex, w.ownerA, w.partnerA)).toEqual({ setAt: null });
      const first = await newCode(w);
      expect(first.devicesRevoked).toBe(0);
      expect(await storeCodeStatusSql(w.ex, w.ownerA, w.partnerA)).toEqual({ setAt: expect.any(String) });
      await newCode(w);
      const [row] = await tx`select count(*)::int as n from app.counter_store_codes where partner_id = ${w.partnerA}`;
      expect(row?.n).toBe(1);
      const audit = await tx`select after::text as after from app.audit_logs where partner_id = ${w.partnerA} and action = 'counter_store_code.set' order by created_at`;
      expect(audit).toHaveLength(2);
      expect(String(audit[0]?.after)).toContain('"first": true');
      expect(String(audit[1]?.after)).toContain('"first": false');
      for (const a of audit) expect(String(a.after)).not.toContain(first.digest);
      // A suspended owner account is no owner.
      await tx`update app.accounts set status = 'suspended' where id = ${w.ownerA}`;
      expect(await setStoreCodeSql(w.ex, w.ownerA, w.partnerA, hex64())).toBe("not_found");
    }));

  it("regenerating signs out EVERY device of the store (and only of this store), ending their shifts", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { digest } = await newCode(w);
      const one = await enroll(w, digest);
      const two = await enroll(w, digest);
      if (typeof one === "string" || typeof two === "string") throw new Error("enrol failed");
      // A device of store B stays on.
      const [devB] = await tx<{ id: string }[]>`insert into app.counter_devices (partner_id, link_id, token_digest, store_enrolled_at) values (${w.partnerB}, ${w.linkB}, ${hex64()}, now()) returning id`;
      expect(await attendantSql(w.ex, w.partnerA, w.ana, one.deviceId)).toMatchObject({ id: w.ana });
      const again = await newCode(w);
      expect(again.devicesRevoked).toBe(2);
      expect(await attendantSql(w.ex, w.partnerA, w.ana, one.deviceId)).toBeNull();
      expect(await attendantSql(w.ex, w.partnerA, w.bia, two.deviceId)).toBeNull();
      const [b] = await tx`select revoked_at is null as live from app.counter_devices where id = ${devB!.id}`;
      expect(b?.live).toBe(true);
      expect(String((await tx`select after::text as after from app.audit_logs where partner_id = ${w.partnerA} and action = 'counter_store_code.set' order by created_at desc limit 1`)[0]?.after)).toContain('"devices_revoked": 2');
    }));
});

describe("releasing a device with the store code", () => {
  it("the right code releases the device FOR THE STORE (no attendant rows), audited without secrets; a known device is reused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { digest } = await newCode(w);
      const first = await enroll(w, digest);
      if (typeof first === "string") throw new Error(first);
      expect(first.created).toBe(true);
      const [row] = await tx`select store_enrolled_at is not null as enrolled from app.counter_devices where id = ${first.deviceId}`;
      expect(row?.enrolled).toBe(true);
      expect(await tx`select 1 from app.counter_device_staff where device_id = ${first.deviceId}`).toHaveLength(0);
      expect(await enroll(w, digest, first.deviceId)).toEqual({ deviceId: first.deviceId, created: false });
      const audit = await tx`select after::text as after from app.audit_logs where partner_id = ${w.partnerA} and action = 'counter_device.enrolled'`;
      expect(audit).toHaveLength(2);
      for (const a of audit) expect(String(a.after)).not.toMatch(/digest|token|[0-9a-f]{64}/);
    }));

  it("a wrong code, the code of another store, a regenerated (old) code or no code at all releases nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await enroll(w, hex64())).toBe("wrong_code"); // the store has no code yet
      const old = await newCode(w);
      const other = await newCode(w, w.partnerB, w.ownerB);
      expect(await enroll(w, hex64())).toBe("wrong_code");
      expect(await enroll(w, other.digest)).toBe("wrong_code");
      await newCode(w);
      expect(await enroll(w, old.digest)).toBe("wrong_code");
      const [devices] = await tx`select count(*)::int as n from app.counter_devices where partner_id = ${w.partnerA}`;
      expect(devices?.n).toBe(0);
    }));

  it("a rotated link or a paused store releases nothing ('gone')", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { digest } = await newCode(w);
      await setPartnerStatus(tx, w.partnerA, "paused");
      expect(await enroll(w, digest)).toBe("gone");
      await setPartnerStatus(tx, w.partnerA, "active");
      await w.asOwner(w.ownerA, (e) => rotateLinkSql(e, w.partnerA, w.ownerA, linkCode()));
      expect(await enroll(w, digest)).toBe("gone");
    }));

  it("a device of the old per-attendant release is 'not enrolled' until it types the store code", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const token = hex64();
      const [legacy] = await tx<{ id: string }[]>`insert into app.counter_devices (partner_id, link_id, token_digest) values (${w.partnerA}, ${w.linkA}, ${token}) returning id`;
      await tx`insert into app.counter_device_staff (device_id, staff_id, partner_id) values (${legacy!.id}, ${w.ana}, ${w.partnerA})`;
      expect(await deviceByTokenDigestSql(w.ex, w.linkA, token)).toEqual({ id: legacy!.id, status: "not_enrolled" });
      expect(await attendantSql(w.ex, w.partnerA, w.ana, legacy!.id)).toBeNull();
    }));
});

describe("what the link says about itself", () => {
  it("the current link of a paused store is 'not active' with its name; unknown and rotated codes are null", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await setPartnerStatus(tx, w.partnerA, "paused");
      const [p] = await tx`select trade_name from app.partners where id = ${w.partnerA}`;
      expect(await linkByCodeSql(w.ex, w.codeA)).toEqual({ active: false, storeName: p?.trade_name });
      expect(await linkByCodeSql(w.ex, "zzzzzzzzzz")).toBeNull();
      await w.asOwner(w.ownerB, (e) => rotateLinkSql(e, w.partnerB, w.ownerB, linkCode()));
      expect(await linkByCodeSql(w.ex, w.codeB)).toBeNull();
    }));

  it("the store's time zone comes from its primary location's state (Brasília time without one)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(w.context.timeZone).toBe("America/Sao_Paulo");
      await tx`insert into app.partner_locations (partner_id, label, address, city, state, is_primary) values (${w.partnerA}, 'Loja', 'Rua das Flores, 10', 'Manaus', 'AM', true)`;
      expect(await linkByCodeSql(w.ex, w.codeA)).toMatchObject({ active: true, link: { timeZone: "America/Manaus" } });
    }));
});

/** The application on top of the real statements, with an in-memory limiter (the real one runs outside this transaction). */
function appDeps(w: W, cookie: { token: string | null }, used: Record<string, number> = {}) {
  const counts = new Map<string, number>(Object.entries(used));
  const fits = (checks: readonly RateCheck[]) => ({ allowed: checks.every((c) => (counts.get(c.rule.bucket) ?? 0) + 1 <= c.rule.limit), retryAfterSeconds: 600 });
  const PIN_DIGEST = hex64();
  const deps = {
    store: {
      attendantByPin: (partnerId: string, digest: string, deviceId: string | null) => attendantByPinSql(w.ex, partnerId, digest, deviceId),
      attendant: (partnerId: string, staffId: string, deviceId: string | null) => attendantSql(w.ex, partnerId, staffId, deviceId),
    },
    shifts: { read: async () => null, write: async () => undefined, clear: async () => undefined },
    pinDigest: (_p: string, pin: string) => (pin === "4827" ? PIN_DIGEST : hex64()),
    now: () => Date.now(),
    limiter: {
      hit: async (checks: readonly RateCheck[]) => {
        const v = fits(checks);
        for (const c of checks) counts.set(c.rule.bucket, (counts.get(c.rule.bucket) ?? 0) + 1);
        return v;
      },
      peek: async (checks: readonly RateCheck[]) => fits(checks),
    },
    events: { record: async () => undefined },
    links: {
      linkByCode: (code: string) => linkByCodeSql(w.ex, code),
      deviceByTokenDigest: (linkId: string, digest: string) => deviceByTokenDigestSql(w.ex, linkId, digest),
      enroll: (input: Parameters<typeof enrollSql>[1]) => enrollSql(w.ex, input),
    },
    deviceCookie: { read: async () => cookie.token, write: async (_code: string, token: string) => { cookie.token = token; } },
    newDeviceToken: () => hex64(),
    deviceTokenDigest: (token: string) => token, // the token is already a hex64 here
    accessCodeDigest: (_p: string, code: string) => `${code}`.padEnd(64, "0").replace(/[^0-9a-f]/g, "0"),
  };
  return { deps: deps as unknown as LinkDeps, PIN_DIGEST };
}

const request = { requestIp: "203.0.113.9", userAgent: null };

describe("every outcome of the link, end to end (D159)", () => {
  it("link_unknown, store_paused, device_not_enrolled, wrong_store_code (tries left), store_code_locked, then a released device", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const cookie = { token: null as string | null };
      const { deps } = appDeps(w, cookie, { "counter_code.ip": 3 });
      // The store code is "k7m29qxa"; its digest as the fake HMAC above makes it.
      await tx`insert into app.counter_store_codes (partner_id, code_digest) values (${w.partnerA}, ${"k7m29qxa".padEnd(64, "0").replace(/[^0-9a-f]/g, "0")})`;

      expect((await openLink(deps, "zzzzzzzzzz", request)).closed).toEqual({ reason: "link_unknown" });
      await setPartnerStatus(tx, w.partnerA, "paused");
      expect((await openLink(deps, w.codeA, request)).closed).toMatchObject({ reason: "store_paused" });
      await setPartnerStatus(tx, w.partnerA, "active");

      const opening = await openLink(deps, w.codeA, request);
      expect(opening.state).toMatchObject({ actor: null, enrolled: false, device: "none" });
      expect(linkRefusalOf(await enrollWithCode(deps, w.codeA, opening, { code: "ZZZZ-ZZZZ" }, request))).toEqual({ reason: "wrong_store_code", attemptsLeft: 1 });
      expect(linkRefusalOf(await enrollWithCode(deps, w.codeA, opening, { code: "ZZZZ-ZZZY" }, request))).toMatchObject({ reason: "store_code_locked", untilLabel: expect.stringMatching(/^\d{1,2}h(\d{2})?$/) });
      // Locked: even the right code waits.
      expect(linkRefusalOf(await enrollWithCode(deps, w.codeA, opening, { code: "K7M2-9QXA" }, request))).toMatchObject({ reason: "store_code_locked" });

      const fresh = appDeps(w, cookie).deps;
      expect(await enrollWithCode(fresh, w.codeA, await openLink(fresh, w.codeA, request), { code: "K7M2-9QXA" }, request)).toEqual({ success: true, data: { enrolled: true } });
      expect((await openLink(fresh, w.codeA, request)).state).toMatchObject({ enrolled: true, device: "enrolled" });
    }));

  it("wrong_pin with tries left, pin_locked, then device_revoked after the owner regenerates the code, and device_expired", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { digest } = await newCode(w);
      const token = hex64();
      const released = await enroll(w, digest, null, token);
      if (typeof released === "string") throw new Error(released);
      const cookie = { token: token as string | null };
      const { deps, PIN_DIGEST } = appDeps(w, cookie, { "counter_pin.device": 17 });
      await tx`update app.partner_staff set pin_digest = ${PIN_DIGEST} where id = ${w.bia}`;
      const opening = await openLink(deps, w.codeA, request);
      const actor = opening.state?.actor as DeviceActor;
      expect(actor).toMatchObject({ deviceId: released.deviceId, timeZone: "America/Sao_Paulo" });

      // Any active attendant of the store opens a shift on the store's device.
      expect(await startShift(deps, actor, { pin: "4827" })).toMatchObject({ success: true });
      expect(linkRefusalOf(await startShift(deps, actor, { pin: "0000" }))).toEqual({ reason: "wrong_pin", attemptsLeft: 1 });
      expect(linkRefusalOf(await startShift(deps, actor, { pin: "0000" }))).toMatchObject({ reason: "pin_locked" });

      await newCode(w);
      expect((await openLink(deps, w.codeA, request)).state).toMatchObject({ actor: null, device: "revoked" });

      const other = hex64();
      const second = await enroll(w, (await newCode(w)).digest, null, other);
      if (typeof second === "string") throw new Error(second);
      await tx`update app.counter_devices set last_used_at = now() - interval '31 days' where id = ${second.deviceId}`;
      cookie.token = other;
      expect((await openLink(deps, w.codeA, request)).state).toMatchObject({ actor: null, device: "expired" });
    }));
});
