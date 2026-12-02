import { describe, expect, it, vi } from "vitest";
import { impersonableProfiles, untilLabel, type Profile } from "@/modules/identity";
import { startSupportView, viewableProfiles } from "@/modules/support/application/impersonation";
import { ADMIN, CARD_KEY, CARD_PROFILE, makeDeps, NOT_SUPER, REASON, TARGET, TARGET_ID, WINDOW_ID } from "./harness";

const SESSION = "66666666-6666-4666-8666-666666666666";
const input = { accountId: TARGET_ID, profileKey: CARD_KEY, reason: REASON, adminPassword: "senha-do-admin" };
const ADMIN_PROFILE: Profile = { kind: "role", id: "77777777-7777-4777-8777-777777777777", role: "super_admin", schoolId: null, partnerId: null, networkId: null, scopeName: "izcool pass", clientKind: null };

describe("impersonableProfiles / untilLabel (D157)", () => {
  it("keeps every non-admin profile and drops the admin one", () => {
    expect(impersonableProfiles([ADMIN_PROFILE, CARD_PROFILE])).toEqual([CARD_PROFILE]);
  });

  it("formats the end of the window in Brazil time whatever the server zone", () => {
    expect(untilLabel(new Date("2026-12-02T17:32:00Z"))).toBe("até 14:32");
    expect(untilLabel(new Date("2026-12-02T02:05:00Z"))).toBe("até 23:05");
  });
});

describe("startSupportView (D157)", () => {
  it("opens the window for a profile of the account and goes to that area's home", async () => {
    const deps = makeDeps();
    expect(await startSupportView(deps, ADMIN, SESSION, input)).toEqual({ success: true, data: { windowId: WINDOW_ID, redirectTo: "/carteirinha" } });
    expect(deps.impersonation.start).toHaveBeenCalledWith({ accountId: ADMIN.accountId, sessionId: SESSION, requestIp: ADMIN.requestIp }, TARGET_ID, CARD_KEY, REASON);
    expect(deps.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "support.impersonation_start" }));
  });

  it("refuses non admins, a short reason, a wrong password and a profile the account does not hold, opening nothing", async () => {
    const deps = makeDeps({ auth: { confirmPassword: vi.fn(async () => "wrong" as const) } });
    expect((await startSupportView(deps, NOT_SUPER, SESSION, input)).success).toBe(false);
    expect((await startSupportView(deps, ADMIN, SESSION, { ...input, reason: "curto" })).success).toBe(false);
    expect((await startSupportView(deps, ADMIN, SESSION, { ...input, profileKey: "c:99999999-9999-4999-8999-999999999999" })).success).toBe(false);
    expect((await startSupportView(deps, ADMIN, SESSION, input)).success).toBe(false);
    expect(deps.impersonation.start).not.toHaveBeenCalled();
  });

  it("refuses a suspended account, another super admin and oneself", async () => {
    const suspended = makeDeps({ store: { target: vi.fn(async () => ({ ...TARGET, status: "suspended" as const })) } });
    const other = makeDeps({ store: { target: vi.fn(async () => ({ ...TARGET, isSuperAdmin: true })) } });
    const self = makeDeps({ store: { target: vi.fn(async () => ({ ...TARGET, id: ADMIN.accountId })) } });
    for (const deps of [suspended, other, self]) {
      const result = await startSupportView(deps, ADMIN, SESSION, input);
      expect(result.success).toBe(false);
      expect(deps.impersonation.start).not.toHaveBeenCalled();
    }
  });
});

describe("viewableProfiles (D157)", () => {
  it("offers the non-admin profiles, nothing to non admins or for accounts that cannot be viewed", async () => {
    const deps = makeDeps();
    expect(await viewableProfiles(deps, ADMIN, TARGET_ID)).toEqual([{ key: CARD_KEY, label: "Carteirinha de aluno · Escola Modelo" }]);
    expect(await viewableProfiles(deps, NOT_SUPER, TARGET_ID)).toEqual([]);
    expect(await viewableProfiles(makeDeps({ store: { target: vi.fn(async () => ({ ...TARGET, isSuperAdmin: true })) } }), ADMIN, TARGET_ID)).toEqual([]);
    expect(await viewableProfiles(makeDeps({ store: { target: vi.fn(async () => null) } }), ADMIN, TARGET_ID)).toEqual([]);
  });
});
