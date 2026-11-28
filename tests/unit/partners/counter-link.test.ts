import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { createCounterLink, generateAccessCode, revokeCounterDevice, rotateCounterLink } from "@/modules/partners/application/counter-link";
import type { PartnersDeps } from "@/modules/partners/application/ports";
import { counterLinkUrl } from "@/modules/partners/domain/counter-link";

const PARTNER = "33333333-3333-4333-8333-333333333333";
const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "44444444-4444-4444-8444-444444444444";
const DEVICE_ID = "55555555-5555-4555-8555-555555555555";
const owner = { accountId: ACCOUNT, requestIp: "203.0.113.9", partnerId: PARTNER };
const nobody = { ...owner, partnerId: null };

type Store = PartnersDeps["counterLinks"];
function deps(links: Partial<{ [K in keyof Store]: ReturnType<typeof vi.fn> }> = {}, exhausted = false) {
  const d = {
    counterLinks: {
      create: vi.fn(async () => ({ id: "l" })),
      rotate: vi.fn(async () => ({ id: "l2" })),
      setAccessCode: vi.fn(async () => "ok" as const),
      revokeDevice: vi.fn(async () => "ok" as const),
      ...links,
    },
    newLinkCode: vi.fn(() => "k7m29qxa4b"),
    newAccessCode: vi.fn(() => "k7m29qxa"),
    accessCodeDigest: vi.fn((partnerId: string, code: string) => `${partnerId}:${code}`),
    limiter: { hit: vi.fn(async (_checks: readonly RateCheck[]) => ({ allowed: !exhausted, retryAfterSeconds: 90 })) },
    events: { record: vi.fn(async () => undefined) },
  };
  return d as unknown as PartnersDeps & typeof d;
}

describe("the owner's use cases for the counter link (D139)", () => {
  it("every one needs the owner of the store (the store comes from the profile) and the write budget", async () => {
    const d = deps();
    for (const run of [
      () => createCounterLink(d, nobody),
      () => rotateCounterLink(d, nobody),
      () => generateAccessCode(d, nobody, { staffId: STAFF_ID }),
      () => revokeCounterDevice(d, nobody, { staffId: STAFF_ID, deviceId: DEVICE_ID }),
    ]) expect(await run()).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    const limited = deps({}, true);
    expect(await createCounterLink(limited, owner)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(limited.counterLinks.create).not.toHaveBeenCalled();
  });

  it("creates a link; a second one is a conflict, not another link", async () => {
    const d = deps();
    expect(await createCounterLink(d, owner)).toEqual({ success: true, data: { created: true } });
    expect(d.counterLinks.create).toHaveBeenCalledWith(owner, "k7m29qxa4b");
    expect(await createCounterLink(deps({ create: vi.fn(async () => "exists" as const) }), owner)).toMatchObject({ success: false, error: { code: "CONFLICT" } });
  });

  it("draws another code when one is taken, a few times, then gives up", async () => {
    const taken = vi.fn(async () => "code_taken" as const);
    const once = vi.fn().mockResolvedValueOnce("code_taken").mockResolvedValue({ id: "l" });
    const d = deps({ create: once });
    expect(await createCounterLink(d, owner)).toMatchObject({ success: true });
    expect(d.newLinkCode).toHaveBeenCalledTimes(2);
    const never = deps({ rotate: taken });
    expect(await rotateCounterLink(never, owner)).toMatchObject({ success: false, error: { code: "INTERNAL" } });
    expect(taken).toHaveBeenCalledTimes(3);
  });

  it("rotating needs an active link", async () => {
    expect(await rotateCounterLink(deps(), owner)).toEqual({ success: true, data: { rotated: true } });
    expect(await rotateCounterLink(deps({ rotate: vi.fn(async () => "no_link" as const) }), owner)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("the personal code comes back once as XXXX-XXXX, and only its HMAC with the store goes to the database", async () => {
    const d = deps();
    expect(await generateAccessCode(d, owner, { staffId: STAFF_ID })).toEqual({ success: true, data: { code: "K7M2-9QXA" } });
    expect(d.counterLinks.setAccessCode).toHaveBeenCalledWith(owner, STAFF_ID, `${PARTNER}:k7m29qxa`);
    expect(JSON.stringify(d.counterLinks.setAccessCode.mock.calls)).not.toContain("K7M2-9QXA");
  });

  it("an attendant of another store (or a missing one) is not found; a malformed id is a validation error", async () => {
    expect(await generateAccessCode(deps({ setAccessCode: vi.fn(async () => "not_found" as const) }), owner, { staffId: STAFF_ID })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await generateAccessCode(deps(), owner, { staffId: "x" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(await revokeCounterDevice(deps(), owner, { staffId: STAFF_ID, deviceId: "x" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("switching a device off reports a device already off as not found", async () => {
    const d = deps();
    expect(await revokeCounterDevice(d, owner, { staffId: STAFF_ID, deviceId: DEVICE_ID })).toEqual({ success: true, data: { revoked: true } });
    expect(d.counterLinks.revokeDevice).toHaveBeenCalledWith(owner, STAFF_ID, DEVICE_ID);
    expect(await revokeCounterDevice(deps({ revokeDevice: vi.fn(async () => "not_found" as const) }), owner, { staffId: STAFF_ID, deviceId: DEVICE_ID })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });
});

describe("counterLinkUrl", () => {
  it("is the site address plus /balcao/<code>, with no double slash", () => {
    expect(counterLinkUrl("https://app.izcool.com.br", "k7m29qxa4b")).toBe("https://app.izcool.com.br/balcao/k7m29qxa4b");
    expect(counterLinkUrl("https://app.izcool.com.br/", "k7m29qxa4b")).toBe("https://app.izcool.com.br/balcao/k7m29qxa4b");
  });
});
