import { describe, expect, it } from "vitest";
import { emptyCounters, pushRates, rate, shapeSources, STORE_PUSH_SOURCES, sumCounters } from "@/modules/statistics/domain/push";

const c = (over: Partial<ReturnType<typeof emptyCounters>>) => ({ ...emptyCounters(), ...over });

describe("push rates", () => {
  it("is null when the base is 0", () => {
    expect(rate(3, 0)).toBeNull();
    expect(pushRates(emptyCounters())).toEqual({ delivered: null, displayed: null, clicked: null, read: null });
  });

  it("divides by the right base", () => {
    expect(pushRates(c({ devicesTargeted: 10, delivered: 8, displayed: 4, clicked: 2, recipients: 20, readInInbox: 5 }))).toEqual({ delivered: 0.8, displayed: 0.5, clicked: 0.25, read: 0.25 });
  });
});

describe("shapeSources", () => {
  it("returns every source in order, zero-filled, and drops unknown ones", () => {
    const rows = shapeSources([{ source: "offer", ...c({ sends: 2, delivered: 5 }) }, { source: "other", ...c({ sends: 9 }) }]);
    expect(rows.map((r) => r.source)).toEqual(["system", "platform_notice", "school_notice", "offer", "birthday", "winback"]);
    expect(rows.find((r) => r.source === "offer")).toMatchObject({ label: "Ofertas", sends: 2, delivered: 5 });
    expect(rows.find((r) => r.source === "system")?.sends).toBe(0);
  });

  it("limits to the wanted sources for a store", () => {
    expect(shapeSources([], STORE_PUSH_SOURCES).map((r) => r.label)).toEqual(["Ofertas", "Aniversário", "Reconquista"]);
  });

  it("sums the counters", () => {
    expect(sumCounters([c({ sends: 1, clicked: 2 }), c({ sends: 3, clicked: 1 })])).toMatchObject({ sends: 4, clicked: 3 });
  });
});
