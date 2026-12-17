import { describe, expect, it } from "vitest";
import { networkFigures, unitHasProblem, type UnitHealthInput } from "@/modules/tenancy/domain/network-health";
import { toNetworkChangeEntry, type NetworkChange } from "@/modules/tenancy/domain/network-changes";
import type { SchoolStatus } from "@/modules/tenancy/domain/school";

const OK: UnitHealthInput & { status: SchoolStatus } = { status: "active", members: 100, memberLimit: 500, activated: 80, stalePhotos: 0, ageDays: 90 };

describe("unitHasProblem / networkFigures (D181)", () => {
  it("a suspended unit is a problem; one with an alert too; a cancelled one never is", () => {
    expect(unitHasProblem(OK)).toBe(false);
    expect(unitHasProblem({ ...OK, status: "suspended" })).toBe(true);
    expect(unitHasProblem({ ...OK, stalePhotos: 2 })).toBe(true);
    expect(unitHasProblem({ ...OK, status: "cancelled", stalePhotos: 2 })).toBe(false);
  });

  it("sums cards and limits and counts the units with a problem", () => {
    expect(networkFigures([OK, { ...OK, members: 460 }, { ...OK, status: "suspended" }])).toEqual({ units: 3, members: 660, memberLimit: 1500, problems: 2 });
    expect(networkFigures([])).toEqual({ units: 0, members: 0, memberLimit: 0, problems: 0 });
  });
});

describe("toNetworkChangeEntry (D181)", () => {
  const base: NetworkChange = { id: "1", at: "2026-12-10T12:00:00Z", action: "network.rename", actorName: "Caio", schoolName: null, before: { name: "Rede A" }, after: { name: "Rede B" }, reason: "Marca nova" };

  it("a network audit row reads with its own labels and the author's name only", () => {
    expect(toNetworkChangeEntry(base)).toMatchObject({
      title: "Rede renomeada", author: "Caio", reason: "Marca nova", changes: [{ label: "Nome", before: "Rede A", after: "Rede B" }],
    });
  });

  it("a school status change names the institution and the new status", () => {
    const entry = toNetworkChangeEntry({ ...base, action: "school.status", schoolName: "Escola Alfa", before: { status: "active" }, after: { status: "suspended" }, reason: null });
    expect(entry.title).toBe("Situação da instituição alterada: Escola Alfa");
    expect(entry.changes).toEqual([{ label: "Situação", before: "Ativa", after: "Suspensa" }]);
  });

  it("a removed author is named as such", () => {
    expect(toNetworkChangeEntry({ ...base, actorName: null }).author).toBe("pessoa removida");
  });
});
