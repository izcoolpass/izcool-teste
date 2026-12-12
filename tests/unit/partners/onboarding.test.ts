import { describe, expect, it } from "vitest";
import { partnershipStepDone, storeOnboarding, type OnboardingFacts } from "@/modules/partners/domain/onboarding";

const nothing: OnboardingFacts = { partnerships: [], phone: null, whatsapp: null, locations: 0, activeStaff: 0, offers: 0 };
const done: OnboardingFacts = { partnerships: ["active"], phone: "+5562999999999", whatsapp: null, locations: 1, activeStaff: 1, offers: 1 };

describe("storeOnboarding", () => {
  it("lists the five steps in the order they unblock each other, all open for a new store", () => {
    const o = storeOnboarding(nothing);
    expect(o.steps.map((s) => s.id)).toEqual(["partnership", "profile", "address", "staff", "offer"]);
    expect(o.doneCount).toBe(0);
    expect(o.next?.id).toBe("partnership");
  });

  it("is finished when every fact is there, with nothing left to do next", () => {
    const o = storeOnboarding(done);
    expect(o.doneCount).toBe(5);
    expect(o.next).toBeNull();
  });

  it("ticks the profile by a way to reach the store: a phone or a WhatsApp, and nothing optional more", () => {
    const profile = (facts: Partial<OnboardingFacts>) => storeOnboarding({ ...done, ...facts }).steps.find((s) => s.id === "profile")!.done;
    expect(profile({ phone: null, whatsapp: null })).toBe(false);
    expect(profile({ phone: "+5562999999999", whatsapp: null })).toBe(true);
    expect(profile({ phone: null, whatsapp: "+5562999999999" })).toBe(true);
  });

  it("points next at the first open step, whichever it is", () => {
    expect(storeOnboarding({ ...done, locations: 0 }).next).toMatchObject({ id: "address", href: "/parceiro/enderecos" });
    expect(storeOnboarding({ ...done, locations: 0, offers: 0 }).next?.id).toBe("address");
    expect(storeOnboarding({ ...done, offers: 0 }).next).toMatchObject({ id: "offer", href: "/parceiro/ofertas" });
    expect(storeOnboarding({ ...done, activeStaff: 0 }).next?.id).toBe("staff");
  });

  it("says what is missing on every step, in one sentence", () => {
    for (const step of storeOnboarding(nothing).steps) expect(step.hint.length, step.id).toBeGreaterThan(20);
  });

  it("counts partial progress", () => {
    expect(storeOnboarding({ ...nothing, partnerships: ["active"], locations: 2 }).doneCount).toBe(2);
  });
});

describe("first steps toast", () => {
  it("announces only when everything is done and it was not shown before", async () => {
    const { shouldAnnounceFirstSteps, firstStepsKey } = await import("@/modules/partners/ui/first-steps-toast");
    expect(shouldAnnounceFirstSteps(true, false)).toBe(true);
    expect(shouldAnnounceFirstSteps(true, true)).toBe(false);
    expect(shouldAnnounceFirstSteps(false, false)).toBe(false);
    expect(firstStepsKey("p1")).not.toBe(firstStepsKey("p2"));
  });

  it("a paused parceria keeps the invite step done: the pause is a separate state, not a step to redo (D142)", () => {
    expect(partnershipStepDone(["paused"])).toBe(true);
    expect(partnershipStepDone(["ended", "paused"])).toBe(true);
    expect(storeOnboarding({ ...done, partnerships: ["paused"] }).next).toBeNull();
  });

  it("only pending or ended parcerias reopen the invite step", () => {
    expect(partnershipStepDone([])).toBe(false);
    expect(partnershipStepDone(["pending"])).toBe(false);
    expect(partnershipStepDone(["ended", "pending"])).toBe(false);
    expect(storeOnboarding({ ...done, partnerships: ["ended"] }).next?.id).toBe("partnership");
  });
});
