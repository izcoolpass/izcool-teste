import { describe, expect, it, vi } from "vitest";
import type { Analytics } from "@/shared/domain/analytics";
import { cancelUse, confirmUse } from "@/modules/counter/application/counter";
import type { CounterDeps } from "@/modules/counter/application/ports";
import { reviewBenefit } from "@/modules/offers/application/benefits";
import type { OffersDeps } from "@/modules/offers/application/ports";
import { reviewPhoto, submitPhoto } from "@/modules/membership/application/photos";
import type { MembershipDeps } from "@/modules/membership/application/ports";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const PHOTO = "77777777-7777-4777-8777-777777777777";
const BENEFIT = "88888888-8888-4888-8888-888888888888";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const SELF = { accountId: "33333333-3333-4333-8333-333333333333", requestIp: null, memberId: MEMBER, schoolId: SCHOOL };

function spy() {
  const track = vi.fn();
  return { analytics: { track } as Analytics, track };
}

describe("analytics events after a successful membership use case", () => {
  const allowed = { limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) }, events: { record: vi.fn(async () => undefined) } };

  it("photo_submitted carries only the school; photo_reviewed maps approve/reject to approved/rejected", async () => {
    const { analytics, track } = spy();
    const photos = { submit: vi.fn(async () => "ok" as const), review: vi.fn(async () => ({ memberId: MEMBER })) };
    const deps = { ...allowed, analytics, photos, photoFiles: { purgeRetired: vi.fn(async () => 0) } } as unknown as MembershipDeps;

    expect((await submitPhoto(deps, SELF, { photoId: PHOTO })).success).toBe(true);
    expect(track).toHaveBeenLastCalledWith("photo_submitted", { school_id: SCHOOL });

    expect((await reviewPhoto(deps, STAFF, { photoId: PHOTO, decision: "reject", reason: "oculos_escuros", note: "" })).success).toBe(true);
    expect(track).toHaveBeenLastCalledWith("photo_reviewed", { school_id: SCHOOL, decision: "rejected" });
  });

  it("emits nothing when the use case fails", async () => {
    const { analytics, track } = spy();
    const photos = { submit: vi.fn(async () => "draft_expired" as const) };
    const deps = { ...allowed, analytics, photos, photoFiles: { purgeRetired: vi.fn() } } as unknown as MembershipDeps;
    expect((await submitPhoto(deps, SELF, { photoId: PHOTO })).success).toBe(false);
    expect(track).not.toHaveBeenCalled();
  });
});

describe("analytics events from offers", () => {
  it("offer_reviewed carries the decision only", async () => {
    const { analytics, track } = spy();
    const deps = { analytics, limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) }, events: { record: vi.fn() }, benefits: { review: vi.fn(async () => "ok" as const) } } as unknown as OffersDeps;
    const moderator = { accountId: STAFF.accountId, requestIp: null, schoolId: SCHOOL, isCoordinator: true };
    const result = await reviewBenefit(deps, moderator, { benefitId: BENEFIT, decision: "approved", note: "" });
    expect(result.success).toBe(true);
    expect(track).toHaveBeenCalledWith("offer_reviewed", { decision: "approved" });
  });
});

describe("analytics events from the counter", () => {
  const PARTNER = "55555555-5555-4555-8555-555555555555";
  const ana = { id: "66666666-6666-4666-8666-666666666666", name: "Ana", locationId: null };
  const NOW = 1_800_000_000_000;
  const actor = { accountId: STAFF.accountId, requestIp: null, partnerId: PARTNER };

  function counter(confirm: unknown) {
    const { analytics, track } = spy();
    const deps = {
      analytics,
      store: { attendant: vi.fn(async () => ana), confirm: vi.fn(async () => confirm), cancel: vi.fn(async () => "ok" as const) },
      shifts: { read: vi.fn(async () => ({ origin: { kind: "account", id: actor.accountId }, partnerId: PARTNER, staffId: ana.id, startedAt: NOW - 1000, lastAt: NOW - 1000 })), write: vi.fn(), clear: vi.fn() },
      now: () => NOW,
      limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })), peek: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) },
      events: { record: vi.fn() },
    } as unknown as CounterDeps;
    return { deps, track };
  }
  const form = { memberId: MEMBER, benefitId: BENEFIT, method: "member_code", photoChecked: "on", purchase: "", courtesy: "" };
  const used = { approved: true, redemptionId: "r1", saving: { savedCents: 0, baseCents: null, mode: "real" }, duplicate: false, courtesy: false, offerType: "permanente" };

  it("redemption_confirmed carries offer type and value mode; the internal offer type never reaches the screen", async () => {
    const { deps, track } = counter(used);
    const result = await confirmUse(deps, actor, form);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("redemption_confirmed", { offer_type: "permanente", value_mode: "real" });
    expect(result).toEqual({ success: true, data: { approved: true, redemptionId: "r1", saving: used.saving, duplicate: false, courtesy: false } });
  });

  it("a courtesy also emits courtesy_granted; a duplicate or a denial emits nothing", async () => {
    const withCourtesy = counter({ ...used, courtesy: true });
    await confirmUse(withCourtesy.deps, actor, { ...form, courtesy: "on" });
    expect(withCourtesy.track.mock.calls.map((c) => c[0])).toEqual(["redemption_confirmed", "courtesy_granted"]);

    const duplicate = counter({ ...used, duplicate: true });
    await confirmUse(duplicate.deps, actor, form);
    const denied = counter({ approved: false, reason: "limite_atingido", nextAt: null, detail: null });
    await confirmUse(denied.deps, actor, form);
    expect(duplicate.track).not.toHaveBeenCalled();
    expect(denied.track).not.toHaveBeenCalled();
  });

  it("redemption_cancelled has no properties", async () => {
    const { deps, track } = counter(used);
    await cancelUse(deps, actor, { redemptionId: "99999999-9999-4999-8999-999999999999", reason: "Cliente desistiu" });
    expect(track).toHaveBeenCalledWith("redemption_cancelled", {});
  });
});
