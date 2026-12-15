import { describe, expect, it } from "vitest";
import { benefitInput } from "@/modules/offers/domain/benefit";
import { AUDIENCE_GROUPS, audienceChoices, audienceLabel, toggleAudience } from "@/shared/domain/audience";

const ids = (kind: "school" | "company", dependents: boolean) => audienceChoices(kind, dependents).map((c) => c.label);

describe("audience boxes (D167)", () => {
  it("shows only what the institution has", () => {
    expect(ids("school", true)).toEqual(["Alunos", "Funcionários", "Dependentes de alunos", "Dependentes de funcionários"]);
    expect(ids("school", false)).toEqual(["Alunos", "Funcionários"]);
    expect(ids("company", true)).toEqual(["Colaboradores", "Dependentes de colaboradores"]);
    expect(ids("company", false)).toEqual(["Colaboradores"]);
  });

  it("every set of boxes covers the four groups, each exactly once", () => {
    for (const kind of ["school", "company"] as const) for (const dependents of [true, false]) {
      expect(audienceChoices(kind, dependents).flatMap((c) => c.groups).sort()).toEqual([...AUDIENCE_GROUPS].sort());
    }
  });

  it("with dependents off they follow the holder's box; the order is always the same", () => {
    const [students, employees] = audienceChoices("school", false);
    expect(toggleAudience(AUDIENCE_GROUPS, employees!, false)).toEqual(["alunos", "dependentes_alunos"]);
    expect(toggleAudience(["funcionarios"], students!, true)).toEqual(["alunos", "funcionarios", "dependentes_alunos"]);
  });
});

describe("audienceLabel (D167)", () => {
  it.each([
    [AUDIENCE_GROUPS, "Alunos, funcionários e dependentes"],
    [["alunos", "dependentes_alunos"], "Alunos e dependentes"],
    [["alunos", "funcionarios"], "Alunos e funcionários"],
    [["alunos", "funcionarios", "dependentes_alunos"], "Alunos, funcionários e dependentes de alunos"],
    [["dependentes_funcionarios"], "Dependentes de funcionários"],
    [["funcionarios"], "Funcionários"],
  ] as const)("%j reads %s", (groups, text) => expect(audienceLabel(groups)).toBe(text));

  it("a company has only colaboradores", () => {
    expect(audienceLabel(AUDIENCE_GROUPS, "company")).toBe("Colaboradores e dependentes");
    expect(audienceLabel(["alunos", "funcionarios"], "company")).toBe("Colaboradores");
  });
});

describe("the form's audience (D167)", () => {
  const form = (audience: string) => benefitInput.safeParse({
    partnershipId: "", title: "20% no cardápio", description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20", audience,
    limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "1", validFromTime: "", validToTime: "", startsAt: "", endsAt: "", maxRedemptions: "",
  });
  it("needs at least one known group and keeps the canonical order", () => {
    expect(form("funcionarios,alunos").data?.audience).toEqual(["alunos", "funcionarios"]);
    for (const bad of ["", ",", "todos", "alunos,admin"]) expect(form(bad).error?.issues.map((i) => i.path[0])).toContain("audience");
  });
});
