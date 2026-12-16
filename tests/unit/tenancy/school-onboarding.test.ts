import { describe, expect, it } from "vitest";
import { schoolOnboarding, type SchoolOnboardingFacts } from "@/modules/tenancy/domain/school-onboarding";
import { clientTerms } from "@/shared/domain/client-terms";

const nothing: SchoolOnboardingFacts = { hasLogo: false, registered: 0, activated: 0, activePartners: 0, approvedPhoto: false };
const done: SchoolOnboardingFacts = { hasLogo: true, registered: 30, activated: 4, activePartners: 1, approvedPhoto: true };
const coordinator = { isCoordinator: true };
const office = { isCoordinator: false };

describe("schoolOnboarding", () => {
  it("lists the five steps in the order they unblock each other, all open for a new school", () => {
    const o = schoolOnboarding(nothing, coordinator);
    expect(o.steps.map((s) => s.id)).toEqual(["identity", "members", "activation", "partner", "photo"]);
    expect(o.steps.map((s) => s.href)).toEqual(["/instituicao/configuracoes", "/instituicao/membros", "/instituicao/codigos", "/instituicao/parceiros", "/instituicao/fotos"]);
    expect(o.doneCount).toBe(0);
    expect(o.complete).toBe(false);
    expect(o.next?.id).toBe("identity");
  });

  it("is complete when every fact is there, with nothing left to do next", () => {
    for (const viewer of [coordinator, office]) {
      const o = schoolOnboarding(done, viewer);
      expect(o.doneCount).toBe(5);
      expect(o.complete).toBe(true);
      expect(o.next).toBeNull();
    }
  });

  it("ticks each step by its own fact", () => {
    const open = (facts: Partial<SchoolOnboardingFacts>) => schoolOnboarding({ ...done, ...facts }, coordinator).steps.filter((s) => !s.done).map((s) => s.id);
    expect(open({ hasLogo: false })).toEqual(["identity"]);
    expect(open({ registered: 0 })).toEqual(["members"]);
    expect(open({ activated: 0 })).toEqual(["activation"]);
    expect(open({ activePartners: 0 })).toEqual(["partner"]);
    expect(open({ approvedPhoto: false })).toEqual(["photo"]);
  });

  it("points the coordination at the first open step, whichever it is", () => {
    expect(schoolOnboarding({ ...done, activated: 0, approvedPhoto: false }, coordinator).next).toMatchObject({ id: "activation", href: "/instituicao/codigos" });
    expect(schoolOnboarding({ ...done, activePartners: 0 }, coordinator).next).toMatchObject({ id: "partner", href: "/instituicao/parceiros" });
  });

  it("skips what only the coordination can do when the office looks", () => {
    const o = schoolOnboarding(nothing, office);
    expect(o.steps.filter((s) => !s.canAct).map((s) => s.id)).toEqual(["identity", "partner"]);
    expect(o.next?.id).toBe("members");
    for (const step of o.steps.filter((s) => !s.canAct)) expect(step.hint).toContain("coordenação");
  });

  it("leaves the office with nothing next, yet not complete, when only coordination steps are open", () => {
    const o = schoolOnboarding({ ...done, hasLogo: false, activePartners: 0 }, office);
    expect(o.next).toBeNull();
    expect(o.complete).toBe(false);
    expect(o.doneCount).toBe(3);
    expect(schoolOnboarding({ ...done, hasLogo: false, activePartners: 0 }, coordinator).next?.id).toBe("identity");
  });

  it("says what is missing on every step, in one sentence without exclamation", () => {
    for (const viewer of [coordinator, office]) {
      for (const step of schoolOnboarding(nothing, viewer).steps) {
        expect(step.hint.length, step.id).toBeGreaterThan(20);
        expect(`${step.label}${step.hint}`).not.toContain("!");
      }
    }
  });

  it("speaks of the company and its RH for a company client (D143)", () => {
    const o = schoolOnboarding(nothing, office, clientTerms("company"));
    const text = o.steps.map((s) => `${s.label} ${s.hint}`).join(" ");
    expect(text).toContain("empresa");
    expect(text).toContain("colaboradores");
    expect(text).toContain("Peça ao RH:");
    expect(text).not.toMatch(/instituicao|aluno|coordenação/);
  });
});
