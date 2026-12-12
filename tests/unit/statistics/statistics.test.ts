import { describe, expect, it, vi } from "vitest";
import { adminStatistics, ownStatistics, parseStatisticsQuery } from "@/modules/statistics/application/statistics";
import type { StatisticsActor, StatisticsDeps } from "@/modules/statistics/application/ports";
import { growth, HOUR_BANDS, ownScope, pauseDuration, pickScope } from "@/modules/statistics/domain/statistics";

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
  const data = { scopeName: null, clients: null, cards: { active: 0, activated: 0, withPhoto: 0 }, usage: { uses: { current: 0, previous: 0 }, savedCents: { current: 0, previous: 0 }, courtesies: { current: 0, previous: 0 } }, ranking: { schools: [], stores: [], offers: [] }, partnerships: { started: 0, ended: 0, paused: 0, pendingOffers: 0 }, pauses: { started: 0, startedByStore: 0, resumed: 0, avgPauseSeconds: null, pausedEverywhere: 0, pausedSomewhere: 0, storesPausedByAdmin: 0, pausedNow: [] }, business: null, health: null, nps: [] };
  const actor: StatisticsActor = { accountId: ID, isSuperAdmin: true };

  it("refuses anyone but the super admin before reading", async () => {
    const read = vi.fn();
    const result = await adminStatistics({ store: { read, readOwn: vi.fn() } } as StatisticsDeps, { ...actor, isSuperAdmin: false }, {});
    expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(read).not.toHaveBeenCalled();
  });

  it("returns the data with the period and scope that were read", async () => {
    const read = vi.fn(async () => data);
    const result = await adminStatistics({ store: { read, readOwn: vi.fn() } }, actor, { periodo: "90d", loja: ID });
    expect(read).toHaveBeenCalledWith(actor, "90d", { kind: "loja", id: ID });
    expect(result).toMatchObject({ success: true, data: { period: "90d", scope: { kind: "loja", id: ID } } });
  });

  it("maps the store's answers to typed errors", async () => {
    const missing = await adminStatistics({ store: { read: async () => "not_found", readOwn: vi.fn() } }, actor, { escola: ID });
    expect(missing).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    const denied = await adminStatistics({ store: { read: async () => "forbidden", readOwn: vi.fn() } }, actor, {});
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

describe("own statistics of a school or a store", () => {
  it("takes the client from the profile: a school role sees its school, the store owner its store, anyone else nothing", () => {
    expect(ownScope({ kind: "role", role: "school_staff", schoolId: ID, partnerId: null })).toEqual({ kind: "escola", id: ID });
    expect(ownScope({ kind: "role", role: "partner_owner", schoolId: null, partnerId: OTHER })).toEqual({ kind: "loja", id: OTHER });
    expect(ownScope({ kind: "role", role: "network_admin", schoolId: null, partnerId: null })).toBeNull();
    expect(ownScope({ kind: "card", schoolId: ID })).toBeNull();
  });

  it("ignores a client in the URL and refuses a profile without one before reading", async () => {
    const readOwn = vi.fn(async () => "forbidden" as const);
    const deps = { store: { read: vi.fn(), readOwn } } as unknown as StatisticsDeps;
    expect(await ownStatistics(deps, { accountId: ID, scope: null }, { escola: OTHER })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(readOwn).not.toHaveBeenCalled();
    await ownStatistics(deps, { accountId: ID, scope: { kind: "escola", id: ID } }, { escola: OTHER, periodo: "7d" });
    expect(readOwn).toHaveBeenCalledWith({ accountId: ID, scope: { kind: "escola", id: ID } }, "7d");
  });

  it("has eight 3-hour bands from 00h to 24h", () => {
    expect([HOUR_BANDS.length, HOUR_BANDS[0], HOUR_BANDS[7]]).toEqual([8, "00h–03h", "21h–24h"]);
  });
});
