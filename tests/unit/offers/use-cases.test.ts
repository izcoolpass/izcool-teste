import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { createBenefit, reviewBenefit, setBenefitStatus, updateBenefit } from "@/modules/offers/application/benefits";
import type { OffersDeps, Refused } from "@/modules/offers/application/ports";

const PARTNER = "33333333-3333-4333-8333-333333333333";
const SCHOOL = "22222222-2222-4222-8222-222222222222";
const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const BENEFIT = "44444444-4444-4444-8444-444444444444";
const PARTNERSHIP = "55555555-5555-4555-8555-555555555555";
const owner = { accountId: ACCOUNT, requestIp: "203.0.113.9", partnerId: PARTNER };
const coordinator = { accountId: ACCOUNT, requestIp: "203.0.113.9", schoolId: SCHOOL, isCoordinator: true };
const office = { ...coordinator, isCoordinator: false };

const form = (extra: Record<string, string> = {}) => ({
  benefitId: BENEFIT, partnershipId: PARTNERSHIP, title: "20% no cardápio", description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20",
  audience: "alunos,funcionarios,dependentes_alunos,dependentes_funcionarios", limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "0,1,2,3,4,5,6", validFromTime: "", validToTime: "",
  startsAt: "", endsAt: "", maxRedemptions: "", ...extra,
});

function deps(options: { exhausted?: boolean; create?: "partnership_not_found" | Refused | { id: string; approval: "approved" | "pending" }; review?: "ok" | "not_found" | "unchanged" } = {}) {
  const d = {
    benefits: {
      create: vi.fn(async () => options.create ?? { id: BENEFIT, approval: "approved" as const }),
      update: vi.fn(async () => ({ approval: "pending" as const })),
      setStatus: vi.fn(async () => "ok" as const),
      review: vi.fn(async () => options.review ?? ("ok" as const)),
    },
    limiter: { hit: vi.fn(async (_checks: readonly RateCheck[]) => ({ allowed: !options.exhausted, retryAfterSeconds: 90 })) },
    events: { record: vi.fn(async () => undefined) },
  };
  return d as unknown as OffersDeps & typeof d;
}

describe("createBenefit (US7.1)", () => {
  it("only a store owner creates, before anything is counted or written", async () => {
    const d = deps();
    expect(await createBenefit(d, { ...owner, partnerId: null }, form())).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.limiter.hit).not.toHaveBeenCalled();
    expect(d.benefits.create).not.toHaveBeenCalled();
  });

  it("creates for the chosen parceria and reports whether the school must still approve", async () => {
    const d = deps({ create: { id: BENEFIT, approval: "pending" } });
    expect(await createBenefit(d, owner, form())).toEqual({ success: true, data: { benefitId: BENEFIT, approval: "pending" } });
    expect(d.benefits.create).toHaveBeenCalledWith(owner, expect.objectContaining({ partnershipId: PARTNERSHIP, title: "20% no cardápio", discountValue: "20.00" }));
  });

  it("needs a school, and a parceria that is not active is a field error", async () => {
    const d = deps();
    expect(await createBenefit(d, owner, form({ partnershipId: "" }))).toMatchObject({ success: false, error: { fields: { partnershipId: [expect.any(String)] } } });
    expect(d.benefits.create).not.toHaveBeenCalled();
    const gone = deps({ create: "partnership_not_found" });
    expect(await createBenefit(gone, owner, form())).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { partnershipId: [expect.any(String)] } } });
  });

  it("words what the database refused", async () => {
    const cap = await createBenefit(deps({ create: { refused: "monthly_cap", cap: 4 } }), owner, form());
    expect(cap).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("até 4") } });
    expect(await createBenefit(deps({ create: { refused: "flash_in_past" } }), owner, form())).toMatchObject({ success: false, error: { fields: { endsAt: [expect.any(String)] } } });
    expect(await createBenefit(deps({ create: { refused: "flash_too_long" } }), owner, form())).toMatchObject({ success: false, error: { fields: { endsAt: [expect.stringContaining("14")] } } });
  });

  it("invalid fields never reach the store; past the budget it answers RATE_LIMITED", async () => {
    const d = deps();
    expect(await createBenefit(d, owner, form({ title: "x" }))).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { title: [expect.any(String)] } } });
    expect(d.benefits.create).not.toHaveBeenCalled();
    const limited = deps({ exhausted: true });
    expect(await createBenefit(limited, owner, form())).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 90 } });
    expect(limited.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.offer_write", partnerId: PARTNER }));
  });
});

describe("updateBenefit and setBenefitStatus", () => {
  it("edits one offer; a malformed id is NOT_FOUND; archiving is a status like the others", async () => {
    const d = deps();
    expect(await updateBenefit(d, owner, form())).toEqual({ success: true, data: { approval: "pending" } });
    expect(d.benefits.update).toHaveBeenCalledWith(owner, BENEFIT, expect.objectContaining({ title: "20% no cardápio" }));
    expect(await updateBenefit(d, owner, form({ benefitId: "x" }))).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await setBenefitStatus(d, owner, { benefitId: BENEFIT, status: "archived" })).toEqual({ success: true, data: { status: "archived" } });
    expect(await setBenefitStatus(d, owner, { benefitId: BENEFIT, status: "draft" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("the type refusal tells the store to create a new offer", async () => {
    const d = deps();
    d.benefits.update.mockResolvedValueOnce({ refused: "offer_type_fixed" } as never);
    expect(await updateBenefit(d, owner, form())).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("nova oferta") } });
  });
});

describe("reviewBenefit (moderation)", () => {
  it("only the coordination decides; the office and a profile without a school are forbidden", async () => {
    const d = deps();
    const raw = { benefitId: BENEFIT, decision: "approved", note: "" };
    expect(await reviewBenefit(d, office, raw)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await reviewBenefit(d, { ...coordinator, schoolId: null }, raw)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.benefits.review).not.toHaveBeenCalled();
  });

  it("approves without a note and drops any note sent with an approval", async () => {
    const d = deps();
    expect(await reviewBenefit(d, coordinator, { benefitId: BENEFIT, decision: "approved", note: "ignorada" })).toEqual({ success: true, data: { decision: "approved" } });
    expect(d.benefits.review).toHaveBeenCalledWith(expect.objectContaining({ schoolId: SCHOOL }), BENEFIT, "approved", null);
  });

  it("a refusal needs a reason before the store is asked", async () => {
    const d = deps();
    expect(await reviewBenefit(d, coordinator, { benefitId: BENEFIT, decision: "rejected", note: "  " })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { note: [expect.any(String)] } } });
    expect(d.benefits.review).not.toHaveBeenCalled();
    expect(await reviewBenefit(d, coordinator, { benefitId: BENEFIT, decision: "rejected", note: "Desconto acima do combinado" })).toEqual({ success: true, data: { decision: "rejected" } });
    expect(d.benefits.review).toHaveBeenCalledWith(expect.anything(), BENEFIT, "rejected", "Desconto acima do combinado");
  });

  it("answers NOT_FOUND for another school's offer and PRECONDITION_FAILED for a repeated decision", async () => {
    expect(await reviewBenefit(deps({ review: "not_found" }), coordinator, { benefitId: BENEFIT, decision: "approved", note: "" })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await reviewBenefit(deps({ review: "unchanged" }), coordinator, { benefitId: BENEFIT, decision: "approved", note: "" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await reviewBenefit(deps(), coordinator, { benefitId: "x", decision: "approved", note: "" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("past the budget it answers RATE_LIMITED for the school too", async () => {
    const d = deps({ exhausted: true });
    expect(await reviewBenefit(d, coordinator, { benefitId: BENEFIT, decision: "approved", note: "" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.offer_review", schoolId: SCHOOL }));
  });
});
