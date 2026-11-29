import { describe, expect, it, vi } from "vitest";
import { adminStatistics, parseStatisticsQuery } from "@/modules/statistics/application/statistics";
import type { StatisticsActor, StatisticsDeps } from "@/modules/statistics/application/ports";
import { growth, pauseDuration, pickScope } from "@/modules/statistics/domain/statistics";

const ID = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

describe("growth", () => {
  it("is the change against the previous period, null without one", () => {
    expect(growth(15, 10)).toBe(0.5);
    expect(growth(5, 10)).toBe(-0.5);
    expect(growth(0, 10)).toBe(-1);
    expect(growth(7, 0)).toBeNull();
    expect(growth(0, 0)).toBeNull();
  });
});

describe("statistics query", () => {
  it("keeps one valid scope and ignores invalid ones", () => {
    expect(pickScope({ escola: ID })).toEqual({ kind: "escola", id: ID });
    expect(pickScope({ loja: ID, escola: "x" })).toEqual({ kind: "loja", id: ID });
    expect(pickScope({ escola: ID, rede: OTHER })).toEqual({ kind: "escola", id: ID });
    expect(pickScope({ escola: "not-a-uuid" })).toBeNull();
    expect(pickScope({ escola: [ID] })).toBeNull();
    expect(pickScope({})).toBeNull();
  });

  it("defaults the period to 30 days", () => {
    expect(parseStatisticsQuery({}).period).toBe("30d");
    expect(parseStatisticsQuery({ periodo: "7d" }).period).toBe("7d");
    expect(parseStatisticsQuery({ periodo: "mes" }).period).toBe("mes");
    expect(parseStatisticsQuery({ periodo: "toString" }).period).toBe("30d");
    expect(parseStatisticsQuery({ periodo: ["7d"] }).period).toBe("30d");
  });
});

describe("adminStatistics", () => {
  const data = { scopeName: null, clients: null, cards: { active: 0, activated: 0, withPhoto: 0 }, usage: { uses: { current: 0, previous: 0 }, savedCents: { current: 0, previous: 0 }, courtesies: { current: 0, previous: 0 } }, ranking: { schools: [], stores: [], offers: [] }, partnerships: { started: 0, ended: 0, paused: 0, pendingOffers: 0 }, pauses: { resumed: 0, avgPauseSeconds: null, pausedEverywhere: 0, pausedSomewhere: 0, storesPausedByAdmin: 0, pausedNow: [] } };
  const actor: StatisticsActor = { accountId: ID, isSuperAdmin: true };

  it("refuses anyone but the super admin before reading", async () => {
    const read = vi.fn();
    const result = await adminStatistics({ store: { read } } as StatisticsDeps, { ...actor, isSuperAdmin: false }, {});
    expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(read).not.toHaveBeenCalled();
  });

  it("returns the data with the period and scope that were read", async () => {
    const read = vi.fn(async () => data);
    const result = await adminStatistics({ store: { read } }, actor, { periodo: "90d", loja: ID });
    expect(read).toHaveBeenCalledWith(actor, "90d", { kind: "loja", id: ID });
    expect(result).toMatchObject({ success: true, data: { period: "90d", scope: { kind: "loja", id: ID } } });
  });

  it("maps the store's answers to typed errors", async () => {
    const missing = await adminStatistics({ store: { read: async () => "not_found" } }, actor, { escola: ID });
    expect(missing).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    const denied = await adminStatistics({ store: { read: async () => "forbidden" } }, actor, {});
    expect(denied).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});

describe("pauseDuration (D142)", () => {
  it("says days from one day up, hours below and 'menos de 1 hora' under an hour", () => {
    expect(pauseDuration(0)).toBe("menos de 1 hora");
    expect(pauseDuration(3_599)).toBe("menos de 1 hora");
    expect(pauseDuration(3_600)).toBe("1 hora");
    expect(pauseDuration(86_399)).toBe("23 horas");
    expect(pauseDuration(86_400)).toBe("1 dia");
    expect(pauseDuration(86_400 * 12.7)).toBe("12 dias");
  });
});
