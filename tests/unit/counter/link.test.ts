import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { currentAttendant, startShift } from "@/modules/counter/application/counter";
import { enrollWithCode, openLink, renewDeviceCookie } from "@/modules/counter/application/link";
import type { Attendant, DeviceActor, LinkContext, LinkDeps } from "@/modules/counter/application/ports";
import type { Shift } from "@/modules/counter/domain/shift";

const PARTNER = "22222222-2222-4222-8222-222222222222";
const STAFF = "33333333-3333-4333-8333-333333333333";
const LINK_ID = "77777777-7777-4777-8777-777777777777";
const DEVICE = "88888888-8888-4888-8888-888888888888";
const OTHER_DEVICE = "99999999-9999-4999-8999-999999999999";
const CODE = "k7m29qxa4b";
const NOW = 1_900_000_000_000;
const request = { requestIp: "203.0.113.9", userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36" };
const ana: Attendant = { id: STAFF, name: "Ana", locationId: null };
const link: LinkContext = { linkId: LINK_ID, partnerId: PARTNER, storeName: "Cantina Nova", code: CODE };
const actor: DeviceActor = { deviceId: DEVICE, linkId: LINK_ID, requestIp: request.requestIp, partnerId: PARTNER };

interface Options {
  link?: LinkContext | null;
  cookie?: string | null;
  device?: { id: string; enrolled: boolean } | null;
  enroll?: { attendant: Attendant; deviceId: string; created: boolean } | "wrong_code" | "gone";
  shift?: Shift | null;
  attendant?: Attendant | null;
  exhausted?: boolean;
  locksAfterFailure?: boolean;
  /** Link-device PIN: the atomic hit answers allowed=false from the Nth call on; the lock bucket admits one. */
  blockAfter?: number;
}

function deps(o: Options = {}) {
  let hits = 0;
  let lockHits = 0;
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
        if (checks[0]?.rule.bucket === "counter_pin_lock.device") return { allowed: (lockHits += 1) === 1, retryAfterSeconds: 120 };
        hits += 1;
        return { allowed: o.blockAfter === undefined || hits < o.blockAfter, retryAfterSeconds: 120 };
      }),
      peek: vi.fn(async (_checks: readonly RateCheck[]) => ({ allowed: !(o.exhausted || (o.locksAfterFailure && hits > 0)), retryAfterSeconds: 120 })),
    },
    events: { record: vi.fn(async () => undefined) },
    links: {
      linkByCode: vi.fn(async () => (o.link === undefined ? link : o.link)),
      deviceByTokenDigest: vi.fn(async () => (o.device === undefined ? null : o.device)),
      enroll: vi.fn(async () => o.enroll ?? { attendant: ana, deviceId: DEVICE, created: true }),
    },
    deviceCookie: { read: vi.fn(async () => (o.cookie === undefined ? null : o.cookie)), write: vi.fn(async () => undefined) },
    newDeviceToken: vi.fn(() => "fresh-token"),
    deviceTokenDigest: vi.fn((token: string) => `digest:${token}`),
    accessCodeDigest: vi.fn((partnerId: string, code: string) => `${partnerId}:${code}`),
  };
  return d as unknown as LinkDeps & typeof d;
}

describe("openLink (D139)", () => {
  it("answers null, without touching the database, for anything that is not a link code", async () => {
    const d = deps();
    for (const bad of ["", "short", "K7M29QXA4B", "../../x", "k7m29qxa40"]) expect(await openLink(d, bad, request), bad).toBeNull();
    expect(d.links.linkByCode).not.toHaveBeenCalled();
  });

  it("unknown, rotated and paused all answer the same: null", async () => {
    expect(await openLink(deps({ link: null }), CODE, request)).toBeNull();
  });

  it("a browser without a cookie, or with a token the database does not know, is an unknown device", async () => {
    expect(await openLink(deps(), CODE, request)).toEqual({ link, actor: null, enrolled: false });
    const stale = deps({ cookie: "old-token", device: null });
    expect(await openLink(stale, CODE, request)).toEqual({ link, actor: null, enrolled: false });
    expect(stale.links.deviceByTokenDigest).toHaveBeenCalledWith(LINK_ID, "digest:old-token");
  });

  it("a known device becomes the actor, bound to this link and store; `enrolled` says whether the PIN pad makes sense", async () => {
    expect(await openLink(deps({ cookie: "t", device: { id: DEVICE, enrolled: true } }), CODE, request)).toEqual({ link, actor, enrolled: true });
    expect(await openLink(deps({ cookie: "t", device: { id: DEVICE, enrolled: false } }), CODE, request)).toMatchObject({ actor, enrolled: false });
  });
});

/** What `openLink` resolved for the request: the link, and a device when the cookie was valid. */
const state = (device = false) => ({ link, actor: device ? actor : null, enrolled: device });

describe("enrollWithCode (D139)", () => {
  it("a right code releases a NEW device, sets its cookie and opens the shift bound to the device", async () => {
    const d = deps();
    expect(await enrollWithCode(d, CODE, state(), { code: "K7M2-9QXA" }, request)).toEqual({ success: true, data: { attendant: "Ana" } });
    // The code is looked up INSIDE the enrolment: one call carries the digest, the device and the link.
    expect(d.links.enroll).toHaveBeenCalledWith({ link, digest: `${PARTNER}:k7m29qxa`, deviceId: null, newTokenDigest: "digest:fresh-token", label: "Chrome · Android", requestIp: request.requestIp });
    expect(d.deviceCookie.write).toHaveBeenCalledWith(CODE, "fresh-token");
    expect(d.shifts.write).toHaveBeenCalledWith({ origin: { kind: "device", id: DEVICE }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW, lastAt: NOW });
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("another attendant on a device that is already released reuses it and renews the same cookie", async () => {
    const d = deps({ cookie: "t", enroll: { attendant: ana, deviceId: DEVICE, created: false } });
    expect(await enrollWithCode(d, CODE, state(true), { code: "k7m29qxa" }, request)).toMatchObject({ success: true });
    expect(d.links.enroll).toHaveBeenCalledWith(expect.objectContaining({ deviceId: DEVICE }));
    expect(d.deviceCookie.write).toHaveBeenCalledWith(CODE, "t");
  });

  it("a wrong code counts per IP (5), per device (known cookie) and per link (30 ceiling); it says nothing about which codes exist", async () => {
    const d = deps({ enroll: "wrong_code", cookie: "t" });
    expect(await enrollWithCode(d, CODE, state(true), { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "FORBIDDEN", message: "Código incorreto." } });
    const rules = (d.limiter.hit.mock.calls[0]![0] as RateCheck[]).map((c) => [c.rule.bucket, c.rule.limit, c.key]);
    expect(rules).toEqual([["counter_code.link", 30, LINK_ID], ["counter_code.ip", 5, request.requestIp], ["counter_code.device", 5, DEVICE]]);
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.code_failed", partnerId: PARTNER, actorAccountId: null, metadata: { link: LINK_ID, device: DEVICE } }));
    expect(d.shifts.write).not.toHaveBeenCalled();
    expect(d.deviceCookie.write).not.toHaveBeenCalled();
  });

  it("without a trusted IP the IP bucket is skipped (the link bucket still counts)", async () => {
    const d = deps({ enroll: "wrong_code" });
    await enrollWithCode(d, CODE, state(), { code: "k7m29qxa" }, { ...request, requestIp: null });
    expect((d.limiter.hit.mock.calls[0]![0] as RateCheck[]).map((c) => c.rule.bucket)).toEqual(["counter_code.link"]);
  });

  it("the failure that fills the budget raises one critical alert; after that the code is not even looked at", async () => {
    const d = deps({ enroll: "wrong_code", locksAfterFailure: true });
    await enrollWithCode(d, CODE, state(), { code: "k7m29qxa" }, request);
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.code_lockout", severity: "critical", partnerId: PARTNER }));
    const before = d.events.record.mock.calls.length;
    expect(await enrollWithCode(d, CODE, state(), { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.links.enroll).toHaveBeenCalledTimes(1);
    expect(d.events.record.mock.calls.length).toBe(before);
  });

  it("a locked link answers before the code is read and counts nothing more", async () => {
    const d = deps({ exhausted: true });
    expect(await enrollWithCode(d, CODE, state(), { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.links.enroll).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("a malformed code is a typo, not a guess: nothing is counted and nothing is looked up", async () => {
    const d = deps();
    for (const code of ["", "K7M2-9QX", "K7M2-9QX0", "K7M2-9QXAB"]) expect(await enrollWithCode(d, CODE, state(), { code }, request), code).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.links.enroll).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("an unknown link answers NOT_FOUND before anything is counted; a link that went away mid-way leaves no cookie behind", async () => {
    const none = deps();
    expect(await enrollWithCode(none, CODE, null, { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(none.limiter.peek).not.toHaveBeenCalled();
    const gone = deps({ enroll: "gone" });
    expect(await enrollWithCode(gone, CODE, state(), { code: "k7m29qxa" }, request)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(gone.deviceCookie.write).not.toHaveBeenCalled();
    expect(gone.shifts.write).not.toHaveBeenCalled();
  });
});

describe("the PIN on a released device (D139)", () => {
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

  it("a wrong PIN is an event about the store and the device (no account) and no lockout yet", async () => {
    const d = deps({ attendant: null });
    expect(await startShift(d, actor, { pin: "0000" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_failed", actorAccountId: null, partnerId: PARTNER, metadata: { device: DEVICE } }));
    expect(d.events.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_lockout" }));
  });

  it("past the limit the PIN is never read; the attempt that crosses it raises ONE critical alert, the blocked ones none", async () => {
    const d = deps({ blockAfter: 1 });
    for (let i = 0; i < 4; i += 1) expect(await startShift(d, actor, { pin: "4827" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
    const lockouts = (d.events.record.mock.calls as unknown as [{ kind: string }][]).filter(([e]) => e.kind === "counter.pin_lockout");
    expect(lockouts).toHaveLength(1);
    expect(lockouts[0]![0]).toMatchObject({ severity: "critical", partnerId: PARTNER, actorAccountId: null, metadata: { device: DEVICE } });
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
