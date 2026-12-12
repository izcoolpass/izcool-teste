import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { currentAttendant, startShift } from "@/modules/counter/application/counter";
import { deviceRefusal, enrollWithCode, openLink, renewDeviceCookie, type LinkOpening } from "@/modules/counter/application/link";
import type { Attendant, DeviceActor, DeviceRowStatus, LinkContext, LinkDeps, LinkLookup } from "@/modules/counter/application/ports";
import { linkRefusalOf } from "@/modules/counter/domain/link-refusal";
import type { Shift } from "@/modules/counter/domain/shift";

const PARTNER = "22222222-2222-4222-8222-222222222222";
const STAFF = "33333333-3333-4333-8333-333333333333";
const LINK_ID = "77777777-7777-4777-8777-777777777777";
const DEVICE = "88888888-8888-4888-8888-888888888888";
const OTHER_DEVICE = "99999999-9999-4999-8999-999999999999";
const CODE = "k7m29qxa4b";
// 2030-03-17T17:46:40Z = 14h46 in São Paulo.
const NOW = 1_900_000_000_000;
const TZ = "America/Sao_Paulo";
const request = { requestIp: "203.0.113.9", userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36" };
const ana: Attendant = { id: STAFF, name: "Ana", locationId: null };
const link: LinkContext = { linkId: LINK_ID, partnerId: PARTNER, storeName: "Cantina Nova", code: CODE, timeZone: TZ };
const actor: DeviceActor = { deviceId: DEVICE, linkId: LINK_ID, requestIp: request.requestIp, partnerId: PARTNER, timeZone: TZ };

interface Options {
  link?: LinkLookup | null;
  cookie?: string | null;
  device?: { id: string; status: DeviceRowStatus } | null;
  enroll?: { deviceId: string; created: boolean } | "wrong_code" | "gone";
  shift?: Shift | null;
  attendant?: Attendant | null;
  /** Hits already counted per bucket before the test acts. */
  used?: Record<string, number>;
  /** The limiter's store is down: every read fails closed. */
  down?: boolean;
}

/** An in-memory sliding counter: `hit` counts, `peek` answers whether one more fits under each check's limit. */
function deps(o: Options = {}) {
  const counts = new Map<string, number>(Object.entries(o.used ?? {}));
  const count = (c: RateCheck) => counts.get(c.rule.bucket) ?? 0;
  const verdict = (checks: readonly RateCheck[]) =>
    o.down ? { allowed: false, retryAfterSeconds: 60, unavailable: true } : { allowed: checks.every((c) => count(c) + 1 <= c.rule.limit), retryAfterSeconds: 120 };
  const d = {
    store: {
      attendantByPin: vi.fn(async () => (o.attendant === undefined ? ana : o.attendant)),
      attendant: vi.fn(async () => (o.attendant === undefined ? ana : o.attendant)),
    },
    shifts: { read: vi.fn(async () => o.shift ?? null), write: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) },
    pinDigest: vi.fn((partnerId: string, pin: string) => `${partnerId}:${pin}`),
    now: () => NOW,
    limiter: {
      hit: vi.fn(async (checks: readonly RateCheck[]) => {
        const before = verdict(checks);
        for (const c of checks) counts.set(c.rule.bucket, count(c) + 1);
        return before;
      }),
      peek: vi.fn(async (checks: readonly RateCheck[]) => verdict(checks)),
    },
    events: { record: vi.fn(async () => undefined) },
    links: {
      linkByCode: vi.fn(async () => (o.link === undefined ? { active: true, link } : o.link)),
      deviceByTokenDigest: vi.fn(async () => (o.device === undefined ? null : o.device)),
      enroll: vi.fn(async () => o.enroll ?? { deviceId: DEVICE, created: true }),
    },
    deviceCookie: { read: vi.fn(async () => (o.cookie === undefined ? null : o.cookie)), write: vi.fn(async () => undefined) },
    newDeviceToken: vi.fn(() => "fresh-token"),
    deviceTokenDigest: vi.fn((token: string) => `digest:${token}`),
    accessCodeDigest: vi.fn((partnerId: string, code: string) => `${partnerId}:${code}`),
  };
  return d as unknown as LinkDeps & typeof d;
}

describe("openLink (D139/D159)", () => {
  it("anything that is not a link code is link_unknown, without touching the database", async () => {
    const d = deps();
    for (const bad of ["", "short", "K7M29QXA4B", "../../x", "k7m29qxa40"]) expect(await openLink(d, bad, request), bad).toEqual({ state: null, closed: { reason: "link_unknown" } });
    expect(d.links.linkByCode).not.toHaveBeenCalled();
  });

  it("an unknown or rotated code is link_unknown; the current link of a paused store is store_paused", async () => {
    expect(await openLink(deps({ link: null }), CODE, request)).toEqual({ state: null, closed: { reason: "link_unknown" } });
    expect(await openLink(deps({ link: { active: false, storeName: "Cantina Nova" } }), CODE, request)).toEqual({ state: null, closed: { reason: "store_paused", storeName: "Cantina Nova" } });
  });

  it("no cookie, or a token the database does not know, is device 'none'", async () => {
    expect(await openLink(deps(), CODE, request)).toEqual({ state: { link, actor: null, enrolled: false, device: "none" }, closed: null });
    const stale = deps({ cookie: "old-token", device: null });
    expect((await openLink(stale, CODE, request)).state).toMatchObject({ actor: null, device: "none" });
    expect(stale.links.deviceByTokenDigest).toHaveBeenCalledWith(LINK_ID, "digest:old-token");
  });

  it("a device released for the store becomes the actor (with the store's time zone); revoked, expired and old per-attendant devices do not", async () => {
    expect(await openLink(deps({ cookie: "t", device: { id: DEVICE, status: "enrolled" } }), CODE, request)).toEqual({ state: { link, actor, enrolled: true, device: "enrolled" }, closed: null });
    for (const status of ["revoked", "expired", "not_enrolled"] as const) {
      expect((await openLink(deps({ cookie: "t", device: { id: DEVICE, status } }), CODE, request)).state, status).toMatchObject({ actor: null, enrolled: false, device: status });
    }
  });

  it("each device state has its own refusal for the screens", () => {
    expect(deviceRefusal("none")).toEqual({ reason: "device_not_enrolled" });
    expect(deviceRefusal("not_enrolled")).toEqual({ reason: "device_not_enrolled" });
    expect(deviceRefusal("revoked")).toEqual({ reason: "device_revoked" });
    expect(deviceRefusal("expired")).toEqual({ reason: "device_expired" });
  });
});

/** What `openLink` resolved for the request: the link, and a released device when the cookie was valid. */
const opening = (device = false): LinkOpening => ({ state: { link, actor: device ? actor : null, enrolled: device, device: device ? "enrolled" : "none" }, closed: null });

describe("enrollWithCode — the STORE's activation code (D159)", () => {
  it("a right code releases a NEW device for the store and sets its cookie; no shift is opened (each attendant uses their PIN)", async () => {
    const d = deps();
    expect(await enrollWithCode(d, CODE, opening(), { code: "K7M2-9QXA" }, request)).toEqual({ success: true, data: { enrolled: true } });
    // The code is matched INSIDE the enrolment: one call carries the digest, the device and the link.
    expect(d.links.enroll).toHaveBeenCalledWith({ link, digest: `${PARTNER}:k7m29qxa`, deviceId: null, newTokenDigest: "digest:fresh-token", label: "Chrome · Android", requestIp: request.requestIp });
    expect(d.deviceCookie.write).toHaveBeenCalledWith(CODE, "fresh-token");
    expect(d.shifts.write).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("a device already released reuses its row and renews the same cookie", async () => {
    const d = deps({ cookie: "t", enroll: { deviceId: DEVICE, created: false } });
    expect(await enrollWithCode(d, CODE, opening(true), { code: "k7m29qxa" }, request)).toMatchObject({ success: true });
    expect(d.links.enroll).toHaveBeenCalledWith(expect.objectContaining({ deviceId: DEVICE }));
    expect(d.deviceCookie.write).toHaveBeenCalledWith(CODE, "t");
  });

  it("a wrong code counts per link (30), IP (5) and device (5), and says how many tries are left", async () => {
    const d = deps({ enroll: "wrong_code", cookie: "t" });
    const result = await enrollWithCode(d, CODE, opening(true), { code: "k7m29qxa" }, request);
    expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN", message: "Código da loja incorreto. Restam 4 tentativas.", fields: { code: ["Código da loja incorreto. Restam 4 tentativas."] } } });
    expect(linkRefusalOf(result)).toEqual({ reason: "wrong_store_code", attemptsLeft: 4 });
    const rules = (d.limiter.hit.mock.calls[0]![0] as RateCheck[]).map((c) => [c.rule.bucket, c.rule.limit, c.key]);
    expect(rules).toEqual([["counter_code.link", 30, LINK_ID], ["counter_code.ip", 5, request.requestIp], ["counter_code.device", 5, DEVICE]]);
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.code_failed", partnerId: PARTNER, actorAccountId: null, metadata: { link: LINK_ID, device: DEVICE } }));
    expect(d.shifts.write).not.toHaveBeenCalled();
    expect(d.deviceCookie.write).not.toHaveBeenCalled();
  });

  it("the count goes down to 1 (singular), and a link budget far from its ceiling never shows", async () => {
    const d = deps({ enroll: "wrong_code", used: { "counter_code.ip": 3 } });
    expect(linkRefusalOf(await enrollWithCode(d, CODE, opening(), { code: "k7m29qxa" }, request))).toEqual({ reason: "wrong_store_code", attemptsLeft: 1 });
    const many = await enrollWithCode(deps({ enroll: "wrong_code" }), CODE, opening(), { code: "k7m29qxa" }, { ...request, requestIp: null });
    expect(many).toMatchObject({ success: false, error: { message: "Código da loja incorreto. Confira com o responsável da loja." } });
  });

  it("without a trusted IP the IP bucket is skipped (the link bucket still counts)", async () => {
    const d = deps({ enroll: "wrong_code" });
    await enrollWithCode(d, CODE, opening(), { code: "k7m29qxa" }, { ...request, requestIp: null });
    expect((d.limiter.hit.mock.calls[0]![0] as RateCheck[]).map((c) => c.rule.bucket)).toEqual(["counter_code.link"]);
  });

  it("the failure that fills the budget answers store_code_locked with the clock in the store's zone and raises one critical alert", async () => {
    const d = deps({ enroll: "wrong_code", used: { "counter_code.ip": 4 } });
    const result = await enrollWithCode(d, CODE, opening(), { code: "k7m29qxa" }, request);
    expect(result).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(linkRefusalOf(result)).toEqual({ reason: "store_code_locked", until: new Date(NOW + 120_000).toISOString(), untilLabel: "14h48" });
    expect(result.success ? "" : result.error.message).toContain("responsável da loja");
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.code_lockout", severity: "critical", partnerId: PARTNER }));
    // After that the code is not even looked at, and no second alert is raised.
    const before = d.events.record.mock.calls.length;
    expect(linkRefusalOf(await enrollWithCode(d, CODE, opening(), { code: "k7m29qxa" }, request))).toMatchObject({ reason: "store_code_locked" });
    expect(d.links.enroll).toHaveBeenCalledTimes(1);
    expect(d.events.record.mock.calls.length).toBe(before);
  });

  it("fails closed when the limiter is down: nothing is looked up", async () => {
    const d = deps({ down: true });
    expect(await enrollWithCode(d, CODE, opening(), { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "UNAVAILABLE" } });
    expect(d.links.enroll).not.toHaveBeenCalled();
  });

  it("a malformed code is a typo, not a guess: nothing is counted and nothing is looked up", async () => {
    const d = deps();
    for (const code of ["", "K7M2-9QX", "K7M2-9QX0", "K7M2-9QXAB"]) expect(await enrollWithCode(d, CODE, opening(), { code }, request), code).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.links.enroll).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("a link that does not open answers its own refusal before anything is counted; one that went away mid-way leaves no cookie", async () => {
    const none = deps();
    expect(linkRefusalOf(await enrollWithCode(none, CODE, { state: null, closed: { reason: "store_paused", storeName: "Cantina Nova" } }, { code: "k7m29qxa" }, request))).toEqual({ reason: "store_paused", storeName: "Cantina Nova" });
    expect(none.limiter.peek).not.toHaveBeenCalled();
    const gone = deps({ enroll: "gone" });
    const result = await enrollWithCode(gone, CODE, opening(), { code: "k7m29qxa" }, request);
    expect(result).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(linkRefusalOf(result)).toEqual({ reason: "link_unknown" });
    expect(gone.deviceCookie.write).not.toHaveBeenCalled();
  });
});

describe("the PIN on a released device (D139/D159)", () => {
  it("counts ONLY per device, every attempt, in one atomic hit BEFORE the PIN is read (a right PIN spends it too)", async () => {
    const d = deps();
    expect(await startShift(d, actor, { pin: "4827" })).toEqual({ success: true, data: { attendant: "Ana" } });
    expect(d.store.attendantByPin).toHaveBeenCalledWith(PARTNER, `${PARTNER}:4827`, DEVICE);
    expect(d.limiter.peek).not.toHaveBeenCalled();
    expect(d.limiter.hit).toHaveBeenCalledTimes(1);
    const [checks, options] = d.limiter.hit.mock.calls[0] as unknown as [RateCheck[], unknown];
    expect(checks.map((c) => [c.rule.bucket, c.rule.limit, c.key])).toEqual([["counter_pin.device", 20, DEVICE]]);
    expect(options).toEqual({ failClosed: true });
    expect(d.shifts.write).toHaveBeenCalledWith({ origin: { kind: "device", id: DEVICE }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW, lastAt: NOW });
  });

  it("a wrong PIN far from the lock says only 'PIN incorreto.'; near it, how many tries are left", async () => {
    const far = deps({ attendant: null });
    const first = await startShift(far, actor, { pin: "0000" });
    expect(first).toMatchObject({ success: false, error: { code: "FORBIDDEN", message: "PIN incorreto.", fields: { pin: ["PIN incorreto."] } } });
    expect(linkRefusalOf(first)).toEqual({ reason: "wrong_pin", attemptsLeft: null });
    expect(far.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_failed", actorAccountId: null, partnerId: PARTNER, metadata: { device: DEVICE } }));
    expect(far.events.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_lockout" }));
    const near = deps({ attendant: null, used: { "counter_pin.device": 16 } });
    const result = await startShift(near, actor, { pin: "0000" });
    expect(result).toMatchObject({ success: false, error: { message: "PIN incorreto. Restam 3 tentativas antes do bloqueio." } });
    expect(linkRefusalOf(result)).toEqual({ reason: "wrong_pin", attemptsLeft: 3 });
  });

  it("the wrong PIN that uses the last try answers pin_locked with the clock in the store's time zone", async () => {
    const d = deps({ attendant: null, used: { "counter_pin.device": 19 } });
    const result = await startShift(d, { ...actor, timeZone: "America/Manaus" }, { pin: "0000" });
    expect(result).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(linkRefusalOf(result)).toEqual({ reason: "pin_locked", until: new Date(NOW + 120_000).toISOString(), untilLabel: "13h48" });
  });

  it("past the limit the PIN is never read; the attempt that crosses it raises ONE critical alert, the blocked ones none", async () => {
    const d = deps({ used: { "counter_pin.device": 20 } });
    for (let i = 0; i < 4; i += 1) {
      const result = await startShift(d, actor, { pin: "4827" });
      expect(result).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
      expect(linkRefusalOf(result)).toMatchObject({ reason: "pin_locked", untilLabel: "14h48" });
    }
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
    const lockouts = (d.events.record.mock.calls as unknown as [{ kind: string }][]).filter(([e]) => e.kind === "counter.pin_lockout");
    expect(lockouts).toHaveLength(1);
    expect(lockouts[0]![0]).toMatchObject({ severity: "critical", partnerId: PARTNER, actorAccountId: null, metadata: { device: DEVICE } });
  });

  it("fails closed when the limiter is down, without calling it a lock", async () => {
    const d = deps({ down: true });
    expect(await startShift(d, actor, { pin: "4827" })).toMatchObject({ success: false, error: { code: "UNAVAILABLE" } });
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
  });

  it("a malformed PIN still spends an attempt (every attempt counts) but is not looked up", async () => {
    const d = deps();
    expect(await startShift(d, actor, { pin: "12" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.limiter.hit).toHaveBeenCalledTimes(1);
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
  });

  it("the live shift belongs to the device that opened it, and the database re-checks the device each time", async () => {
    const shift = (id: string): Shift => ({ origin: { kind: "device", id }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW - 1000, lastAt: NOW - 1000 });
    const own = deps({ shift: shift(DEVICE) });
    expect(await currentAttendant(own, actor)).toEqual(ana);
    expect(own.store.attendant).toHaveBeenCalledWith(PARTNER, STAFF, DEVICE);
    expect(await currentAttendant(deps({ shift: shift(OTHER_DEVICE) }), actor)).toBeNull();
    const asAccount: Shift = { ...shift(DEVICE), origin: { kind: "account", id: DEVICE } };
    expect(await currentAttendant(deps({ shift: asAccount }), actor)).toBeNull();
    expect(await currentAttendant(deps({ shift: shift(DEVICE), attendant: null }), actor)).toBeNull();
  });
});

describe("renewDeviceCookie", () => {
  it("rewrites the same token to push its 30 days forward, and does nothing without one", async () => {
    const withToken = deps({ cookie: "t" });
    await renewDeviceCookie(withToken, CODE);
    expect(withToken.deviceCookie.write).toHaveBeenCalledWith(CODE, "t");
    const without = deps();
    await renewDeviceCookie(without, CODE);
    expect(without.deviceCookie.write).not.toHaveBeenCalled();
  });
});
