import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { storeOnboarding } from "@/modules/partners/domain/onboarding";
import { OnboardingChecklist } from "@/modules/partners/ui/onboarding-checklist";
import { schoolOnboarding } from "@/modules/tenancy/domain/school-onboarding";
import { SchoolChecklist } from "@/modules/tenancy/ui/school-checklist";
import { clientTerms } from "@/shared/domain/client-terms";

const schoolDone = { hasLogo: true, registered: 10, activated: 5, activePartners: 1, approvedPhoto: true };
const storeDone = { partnerships: ["active" as const], phone: "+5511987654321", whatsapp: null, locations: 1, activeStaff: 1, offers: 1 };

describe("onboarding cards are for onboarding only", () => {
  it("the school's first steps card shows while something is open and disappears when everything is done", () => {
    const open = renderToStaticMarkup(<SchoolChecklist onboarding={schoolOnboarding({ ...schoolDone, hasLogo: false }, { isCoordinator: true })} terms={clientTerms("school")} />);
    expect(open).toContain("Primeiros passos da escola");
    expect(renderToStaticMarkup(<SchoolChecklist onboarding={schoolOnboarding(schoolDone, { isCoordinator: true })} terms={clientTerms("school")} />)).toBe("");
  });

  it("the store's first steps card shows while something is open and disappears when everything is done", () => {
    const open = renderToStaticMarkup(<OnboardingChecklist onboarding={storeOnboarding({ ...storeDone, offers: 0 })} />);
    expect(open).toContain("Primeiros passos");
    expect(renderToStaticMarkup(<OnboardingChecklist onboarding={storeOnboarding(storeDone)} />)).toBe("");
  });
});
