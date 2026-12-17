import { beforeEach, describe, expect, it, vi } from "vitest";
import { auditChainStatus } from "@/modules/security/application/audit-chain";

const verify = vi.fn();
const updateTag = vi.fn();

// The cache wrapper is transparent here: the test is about who may read/refresh, and what is invalidated.
vi.mock("next/cache", () => ({ unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn, updateTag }));
vi.mock("@/modules/security/infrastructure/privileged-audit-chain", () => ({ auditChainReader: { verify } }));

const { AUDIT_CHAIN_TAG, lastAuditChainStatus, requestAuditChainCheck } = await import("@/modules/security/infrastructure/audit-chain-last");

const now = () => new Date("2026-11-23T12:00:00Z");

describe("auditChainStatus", () => {
  it("is intact when the check finds no broken row", async () => {
    const result = await auditChainStatus({ verify: async () => null }, { accountId: "a", isSuperAdmin: true }, now);
    expect(result).toEqual({ success: true, data: { intact: true, brokenAtSeq: null, checkedAt: "2026-11-23T12:00:00.000Z" } });
  });

  it("reports the first broken record", async () => {
    const result = await auditChainStatus({ verify: async () => 42 }, { accountId: "a", isSuperAdmin: true }, now);
    expect(result.success && result.data).toMatchObject({ intact: false, brokenAtSeq: 42 });
  });

  it("never runs the check for anyone but the super admin", async () => {
    let called = false;
    const result = await auditChainStatus({ verify: async () => (called = true) && null }, { accountId: "a", isSuperAdmin: false }, now);
    expect(result.success).toBe(false);
    expect(called).toBe(false);
  });
});

const admin = { accountId: "a", isSuperAdmin: true };
const other = { accountId: "b", isSuperAdmin: false };

describe("last audit chain status", () => {
  beforeEach(() => {
    verify.mockReset();
    updateTag.mockReset();
  });

  it("refuses a non-super-admin before touching the check or the cache", async () => {
    expect(await lastAuditChainStatus(other)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(requestAuditChainCheck(other)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(verify).not.toHaveBeenCalled();
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("returns the check result for a super admin", async () => {
    verify.mockResolvedValue(7);
    const result = await lastAuditChainStatus(admin);
    expect(result.success && result.data).toMatchObject({ intact: false, brokenAtSeq: 7 });
  });

  it("'Conferir agora' only invalidates the cached result by tag", () => {
    expect(requestAuditChainCheck(admin)).toEqual({ success: true, data: null });
    expect(updateTag).toHaveBeenCalledWith(AUDIT_CHAIN_TAG);
    expect(verify).not.toHaveBeenCalled();
  });
});
