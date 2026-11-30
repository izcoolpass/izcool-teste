import { describe, expect, it, vi } from "vitest";
import { cancelUseAsOwner, type OwnerCancelDeps } from "@/modules/counter/application/owner-cancel";

const id = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const owner = { accountId: "acc", requestIp: null, partnerId: "store" };
const base = (allowed = true) => ({ limiter: { hit: vi.fn(async () => ({ allowed, retryAfterSeconds: 60 })) }, events: { record: vi.fn(async () => undefined) } });

describe("cancelUseAsOwner (D147)", () => {
  it("passes the profile's store, never input, and maps each outcome", async () => {
    const cancel = vi.fn<OwnerCancelDeps["cancel"]>().mockResolvedValueOnce("ok").mockResolvedValueOnce("too_late").mockResolvedValueOnce("not_found");
    const deps = { cancel, ...base() };
    expect(await cancelUseAsOwner(deps, owner, { redemptionId: id, reason: " Registro errado " })).toEqual({ success: true, data: { cancelled: true } });
    expect(cancel).toHaveBeenCalledWith("acc", "store", id, "Registro errado", null);
    expect((await cancelUseAsOwner(deps, owner, { redemptionId: id, reason: "Motivo" })).success).toBe(false);
    const missing = await cancelUseAsOwner(deps, owner, { redemptionId: id, reason: "Motivo" });
    expect(!missing.success && missing.error.code).toBe("NOT_FOUND");
  });

  it("refuses without a store profile or without a reason, before touching the store", async () => {
    const cancel = vi.fn<OwnerCancelDeps["cancel"]>();
    const noStore = await cancelUseAsOwner({ cancel, ...base() }, { ...owner, partnerId: null }, { redemptionId: id, reason: "Motivo" });
    expect(!noStore.success && noStore.error.code).toBe("FORBIDDEN");
    const noReason = await cancelUseAsOwner({ cancel, ...base() }, owner, { redemptionId: id, reason: "x" });
    expect(!noReason.success && noReason.error.fields?.reason).toBeTruthy();
    const limited = await cancelUseAsOwner({ cancel, ...base(false) }, owner, { redemptionId: id, reason: "Motivo" });
    expect(!limited.success && limited.error.code).toBe("RATE_LIMITED");
    expect(cancel).not.toHaveBeenCalled();
  });
});
