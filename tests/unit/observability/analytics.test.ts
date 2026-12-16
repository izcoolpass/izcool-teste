import { describe, expect, it, vi } from "vitest";
import { sanitizeAnalyticsProperties, sanitizeAnalyticsUrl, sanitizeEventProps } from "@/shared/domain/analytics";
import { noopAnalytics } from "@/shared/infrastructure/analytics/noop";
import { posthogAnalytics, SERVER_DISTINCT_ID } from "@/shared/infrastructure/analytics/posthog";

const SCHOOL = "22222222-2222-4222-8222-222222222222";

describe("sanitizeEventProps (property whitelist)", () => {
  it("strips every key that is not whitelisted for the event", () => {
    const clean = sanitizeEventProps("photo_reviewed", {
      school_id: SCHOOL, decision: "approved", member_id: SCHOOL, account_id: SCHOOL, name: "Maria", cpf: "12345678909", email: "a@b.com", phone: "11912345678", note: "free text",
    });
    expect(clean).toEqual({ school_id: SCHOOL, decision: "approved" });
  });

  it("drops values outside the allowed enum or shape", () => {
    expect(sanitizeEventProps("photo_reviewed", { school_id: "not-a-uuid", decision: "maybe" })).toEqual({});
    expect(sanitizeEventProps("redemption_confirmed", { offer_type: "permanente", value_mode: "real" })).toEqual({ offer_type: "permanente", value_mode: "real" });
    expect(sanitizeEventProps("redemption_confirmed", { offer_type: "Maria da Silva", value_mode: 5 })).toEqual({});
    expect(sanitizeEventProps("courtesy_granted", { member_id: SCHOOL })).toEqual({});
  });

  it("refuses an event name outside the closed union", () => {
    expect(sanitizeEventProps("user_logged_in", { school_id: SCHOOL })).toBeNull();
    expect(sanitizeEventProps("__proto__", {})).toBeNull();
    expect(sanitizeEventProps("toString", {})).toBeNull();
  });
});

describe("posthogAnalytics (server adapter)", () => {
  it("sends the cleaned properties with a non-personal id and person processing off", async () => {
    const captureImmediate = vi.fn(async () => undefined);
    const analytics = posthogAnalytics({ captureImmediate });
    analytics.track("photo_reviewed", { school_id: SCHOOL, decision: "rejected", member_id: "x" } as never);
    await analytics.settled();
    expect(captureImmediate).toHaveBeenCalledWith({
      distinctId: SERVER_DISTINCT_ID, event: "photo_reviewed", properties: { school_id: SCHOOL, decision: "rejected", $process_person_profile: false }, disableGeoip: true,
    });
  });

  it("never throws into the use case when the send fails or hangs", async () => {
    const failing = posthogAnalytics({
      captureImmediate: vi.fn(async () => {
        throw new Error("network down");
      }),
    });
    expect(() => failing.track("redemption_cancelled", {})).not.toThrow();
    await expect(failing.settled()).resolves.toBeUndefined();

    const hanging = posthogAnalytics({ captureImmediate: vi.fn(() => new Promise<void>(() => undefined)) }, 20);
    hanging.track("courtesy_granted", {});
    await expect(hanging.settled()).resolves.toBeUndefined();
  });

  it("does not send an unknown event", async () => {
    const captureImmediate = vi.fn(async () => undefined);
    const analytics = posthogAnalytics({ captureImmediate });
    analytics.track("nope" as never, {} as never);
    await analytics.settled();
    expect(captureImmediate).not.toHaveBeenCalled();
  });

  it("has a no-op adapter for when the key is unset", () => {
    expect(noopAnalytics.track("redemption_cancelled", {})).toBeUndefined();
  });
});

describe("sanitizeAnalyticsUrl (pageviews)", () => {
  it.each([
    ["https://app.izcool.app/instituicao?busca=maria&cpf=12345678909#x", "https://app.izcool.app/instituicao"],
    ["/instituicao/membros/22222222-2222-4222-8222-222222222222", "/instituicao/membros/:id"],
    ["/api/fotos/22222222-2222-4222-8222-222222222222?x=1", "/api/fotos/:id"],
    ["/conta/12345678909/dados", "/conta/:id/dados"],
    ["https://app.izcool.app/ativar/AbCdEfGhIjKlMnOpQrStUvWxYz012345", "https://app.izcool.app/ativar/:id"],
    ["https://app.izcool.app", "https://app.izcool.app"],
    ["/", "/"],
    ["/carteirinha", "/carteirinha"],
  ])("%s -> %s", (input, expected) => {
    expect(sanitizeAnalyticsUrl(input)).toBe(expected);
  });

  it("rewrites every URL-like event property and leaves the rest alone", () => {
    const out = sanitizeAnalyticsProperties({ $current_url: "https://a.test/x/12345678?y=1", $pathname: "/x/12345678", $referrer: "https://a.test/?q=1", $browser: "Chrome", $screen_width: 390 });
    expect(out).toEqual({ $current_url: "https://a.test/x/:id", $pathname: "/x/:id", $referrer: "https://a.test/", $browser: "Chrome", $screen_width: 390 });
  });
});
