import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { generateStoreCode, storeCodeStatus, type StoreCodeDeps } from "@/modules/counter/application/store-code";
import { clockLabel, linkRefusalOf, refusalText, type LinkRefusal } from "@/modules/counter/domain/link-refusal";

const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const owner = { accountId: ACCOUNT, requestIp: "203.0.113.9", partnerId: PARTNER };

function deps(o: { set?: { devicesRevoked: number } | "not_found"; blocked?: boolean } = {}) {
  const d = {
    codes: {
      set: vi.fn(async () => o.set ?? { devicesRevoked: 2 }),
      status: vi.fn(async () => ({ setAt: "2026-12-11 10:00:00+00" })),
    },
    newCode: vi.fn(() => "k7m29qxa"),
    digest: vi.fn((partnerId: string, code: string) => `${partnerId}:${code}`),
    limiter: { hit: vi.fn(async (_c: readonly RateCheck[]) => ({ allowed: !o.blocked, retryAfterSeconds: 300 })) },
  };
  return d as unknown as StoreCodeDeps & typeof d;
}

describe("generateStoreCode (D159)", () => {
  it("returns the code ONCE as XXXX-XXXX, stores only the digest bound to the store, and reports the devices signed out", async () => {
    const d = deps();
    expect(await generateStoreCode(d, owner)).toEqual({ success: true, data: { code: "K7M2-9QXA", devicesRevoked: 2 } });
    expect(d.codes.set).toHaveBeenCalledWith(ACCOUNT, PARTNER, `${PARTNER}:k7m29qxa`, owner.requestIp);
    expect((d.limiter.hit.mock.calls[0]![0] as RateCheck[]).map((c) => [c.rule.bucket, c.key])).toEqual([["partner_write.account", ACCOUNT]]);
  });

  it("only the store owner: no store in the profile, or a role the database no longer confirms, is refused", async () => {
    const d = deps();
    expect(await generateStoreCode(d, { ...owner, partnerId: null })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.codes.set).not.toHaveBeenCalled();
    expect(await generateStoreCode(deps({ set: "not_found" }), owner)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });

  it("the owner's write budget applies before anything is generated", async () => {
    const d = deps({ blocked: true });
    expect(await generateStoreCode(d, owner)).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 300 } });
    expect(d.newCode).not.toHaveBeenCalled();
  });

  it("the status says when the current code was generated, for the owner only", async () => {
    expect(await storeCodeStatus(deps(), owner)).toEqual({ success: true, data: { setAt: "2026-12-11 10:00:00+00" } });
    expect(await storeCodeStatus(deps(), { ...owner, partnerId: null })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});

describe("the counter link's refusals (D159)", () => {
  const all: LinkRefusal[] = [
    { reason: "link_unknown" },
    { reason: "store_paused", storeName: "Cantina Nova" },
    { reason: "device_not_enrolled" },
    { reason: "device_revoked" },
    { reason: "device_expired" },
    { reason: "wrong_store_code", attemptsLeft: 2 },
    { reason: "wrong_store_code", attemptsLeft: null },
    { reason: "store_code_locked", until: "2030-03-17T17:48:40.000Z", untilLabel: "14h48" },
    { reason: "wrong_pin", attemptsLeft: 1 },
    { reason: "pin_locked", until: "2030-03-17T17:48:40.000Z", untilLabel: "14h48" },
  ];

  it("every message is pt-BR without '!', never sends the person to the school, and the ones that need help point to the store owner", () => {
    for (const r of all) {
      const { message } = refusalText(r);
      expect(message, r.reason).not.toMatch(/!|escola|instituição|coordena/i);
      if (r.reason !== "wrong_pin" && !(r.reason === "wrong_store_code" && r.attemptsLeft !== null)) expect(message, r.reason).toContain("responsável da loja");
    }
  });

  it("each refusal has its own stable code and message", () => {
    expect(refusalText({ reason: "link_unknown" }).code).toBe("NOT_FOUND");
    expect(refusalText({ reason: "store_paused", storeName: "Cantina Nova" })).toEqual({ code: "PRECONDITION_FAILED", message: "O balcão de Cantina Nova está pausado no momento. Fale com o responsável da loja." });
    expect(refusalText({ reason: "device_revoked" }).code).toBe("UNAUTHENTICATED");
    expect(refusalText({ reason: "device_expired" }).message).toContain("30 dias sem uso");
    expect(refusalText({ reason: "wrong_pin", attemptsLeft: 1 }).message).toBe("PIN incorreto. Resta 1 tentativa antes do bloqueio.");
    expect(refusalText({ reason: "pin_locked", until: "x", untilLabel: "14h48" })).toEqual({ code: "RATE_LIMITED", message: "PIN bloqueado por muitas tentativas até 14h48. Se precisar, fale com o responsável da loja." });
  });

  it("linkRefusalOf reads the refusal back from a form state, and ignores anything else", () => {
    expect(linkRefusalOf({ success: false, error: { code: "FORBIDDEN", message: "x", refusal: { reason: "wrong_pin", attemptsLeft: 2 } } })).toEqual({ reason: "wrong_pin", attemptsLeft: 2 });
    expect(linkRefusalOf({ success: false, error: { code: "FORBIDDEN", message: "x", refusal: { reason: "made_up" } } })).toBeNull();
    expect(linkRefusalOf({ success: false, error: { code: "FORBIDDEN", message: "x" } })).toBeNull();
    expect(linkRefusalOf({ success: true })).toBeNull();
    expect(linkRefusalOf(null)).toBeNull();
  });

  it("the clock is the store's: '14h48' in São Paulo, '13h48' in Manaus, '9h' on the hour", () => {
    const at = new Date("2030-03-17T17:48:40.000Z");
    expect(clockLabel(at, "America/Sao_Paulo")).toBe("14h48");
    expect(clockLabel(at, "America/Manaus")).toBe("13h48");
    expect(clockLabel(new Date("2030-03-17T12:00:00.000Z"), "America/Sao_Paulo")).toBe("9h");
  });
});
