import { describe, expect, it, vi } from "vitest";
import { saveNetworkNoticePrefs, type NetworkNoticePrefsDeps } from "@/modules/tenancy/application/network-notice-prefs";

const ME = "22222222-2222-4222-8222-222222222222";
const NETWORK = "55555555-5555-4555-8555-555555555555";
const FORM = { unitStatus: "true", capacity: "false", monthlySummary: "true" };

function deps(over: { save?: NetworkNoticePrefsDeps["store"]["save"]; allowed?: boolean } = {}): NetworkNoticePrefsDeps {
  const allowed = over.allowed ?? true;
  return {
    store: { save: over.save ?? vi.fn(async () => "ok" as const) },
    limiter: { hit: vi.fn(async () => (allowed ? { allowed: true, remaining: 1, retryAfterSeconds: 0 } : { allowed: false, remaining: 0, retryAfterSeconds: 90 })) } as unknown as NetworkNoticePrefsDeps["limiter"],
  };
}

describe("saveNetworkNoticePrefs (D181)", () => {
  it("saves for the network of the active profile, never for one from the input", async () => {
    const d = deps();
    expect(await saveNetworkNoticePrefs(d, { accountId: ME, networkId: NETWORK }, { ...FORM, networkId: "other" })).toEqual({ success: true, data: { saved: true } });
    expect(d.store.save).toHaveBeenCalledWith({ accountId: ME, networkId: NETWORK }, NETWORK, { unitStatus: true, capacity: false, monthlySummary: true });
  });

  it("is forbidden without a network profile and writes nothing", async () => {
    const d = deps();
    expect(await saveNetworkNoticePrefs(d, { accountId: ME, networkId: null }, FORM)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.store.save).not.toHaveBeenCalled();
  });

  it("refuses a switch that is not true or false, or a missing one", async () => {
    const d = deps();
    expect(await saveNetworkNoticePrefs(d, { accountId: ME, networkId: NETWORK }, { ...FORM, capacity: "talvez" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(await saveNetworkNoticePrefs(d, { accountId: ME, networkId: NETWORK }, { unitStatus: "true" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.store.save).not.toHaveBeenCalled();
  });

  it("is paced per account", async () => {
    const d = deps({ allowed: false });
    expect(await saveNetworkNoticePrefs(d, { accountId: ME, networkId: NETWORK }, FORM)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.store.save).not.toHaveBeenCalled();
  });

  it("answers forbidden when the database refuses the row (a network the account does not administer)", async () => {
    expect(await saveNetworkNoticePrefs(deps({ save: vi.fn(async () => "forbidden" as const) }), { accountId: ME, networkId: NETWORK }, FORM)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});
