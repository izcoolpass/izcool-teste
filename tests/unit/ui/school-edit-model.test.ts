import { describe, expect, it } from "vitest";
import { changedFields, changesSummary, initialEditValues, parseEditTab, tabsWithErrors } from "@/modules/tenancy/ui/school-edit-model";

const school = {
  kind: "school" as const, name: "Colégio Sol", city: "Recife", state: "PE", planId: "p1", networkId: null,
  whatsapp: "81999998888", memberLimit: 500, slug: "colegio-sol", memberCodePrefix: "SOL",
};
const initial = initialEditValues(school);

describe("school edit: changed fields summary", () => {
  it("nothing changed: tells how the single save works", () => {
    expect(changedFields(initial, { ...initial })).toEqual([]);
    expect(changesSummary([])).toContain("Nenhuma alteração ainda");
  });

  it("lists changes across tabs in tab order", () => {
    const fields = changedFields(initial, { ...initial, planId: "p2", name: "Colégio Lua", kind: "company" });
    expect(fields).toEqual(["kind", "name", "planId"]);
    expect(changesSummary(fields)).toBe("3 alterações: Tipo, Nome, Plano");
    expect(changesSummary(["memberLimit"])).toBe("1 alteração: Limite");
  });

  it("ignores what the server normalizes: spaces, phone mask, prefix case", () => {
    expect(changedFields(initial, { ...initial, name: " Colégio Sol ", whatsapp: "(81) 99999-8888", memberCodePrefix: "sol" })).toEqual([]);
  });

  it("clearing an optional field is a change", () => {
    expect(changedFields(initial, { ...initial, city: "" })).toEqual(["city"]);
  });
});

describe("school edit: which tab has errors", () => {
  it("maps refused fields to their tabs, in tab order, once each", () => {
    expect(tabsWithErrors({ slug: ["x"], memberLimit: ["y"], name: ["z"], city: ["w"] })).toEqual(["dados", "plano", "identificacao"]);
  });

  it("ignores the reason, form-level and empty errors", () => {
    expect(tabsWithErrors({ reason: ["curto"], _form: ["x"], planId: [] })).toEqual([]);
    expect(tabsWithErrors(undefined)).toEqual([]);
  });
});

describe("school edit: tab from the URL", () => {
  it("keeps a known tab and falls back to Dados", () => {
    expect(parseEditTab("plano")).toBe("plano");
    expect(parseEditTab("dependentes")).toBe("dependentes");
    expect(parseEditTab("outra")).toBe("dados");
    expect(parseEditTab(undefined)).toBe("dados");
  });
});
