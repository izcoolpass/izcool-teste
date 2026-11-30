import { describe, expect, it, vi } from "vitest";
import { memberHistory, storeHistory, storeHistoryExport } from "@/modules/history/application/histories";
import type { HistoryDeps, MemberViewer, StoreViewer } from "@/modules/history/application/ports";
import { EXPORT_MAX_ROWS } from "@/modules/history/domain/store-csv";
import type { MemberHistory, StoreHistory, StoreUse } from "@/modules/history/domain/types";

const CARD = { memberId: "m-1", schoolId: "s-1" };
const member: MemberViewer = { accountId: "a-1", card: CARD };
const owner: StoreViewer = { accountId: "a-2", requestIp: "10.0.0.1", partnerId: "p-1" };

const emptyMember: MemberHistory = { totalSavedCents: 0, usesCount: 0, listed: 0, rows: [] };
const emptyStore: StoreHistory = { usesCount: 0, totalSavedCents: 0, listed: 0, rows: [] };
const row = (i: number): StoreUse => ({
  id: `r${i}`, at: new Date("2026-11-15T17:30:00Z"), timeZone: "America/Sao_Paulo", schoolName: "Escola", memberCode: `X-${i}`, memberKind: "student", benefitTitle: "B",
  attendant: "A", purchaseCents: null, discountCents: 0, savedCents: 0, status: "approved", courtesy: false, cancelReason: null, cancellable: false,
});

function deps(over: { memberUses?: HistoryDeps["store"]["memberUses"]; storeUses?: HistoryDeps["store"]["storeUses"]; allowed?: boolean } = {}) {
  const memberUses = vi.fn(over.memberUses ?? (async () => emptyMember));
  const storeUses = vi.fn(over.storeUses ?? (async () => emptyStore));
  const record = vi.fn(async () => undefined);
  const hit = vi.fn(async (_checks: readonly { key: string; rule: { limit: number; windowSeconds: number } }[]) => ({ allowed: over.allowed ?? true, retryAfterSeconds: 120 }));
  const value: HistoryDeps = {
    store: { memberUses, storeUses }, limiter: { hit }, events: { record }, now: () => new Date("2026-11-15T15:00:00Z"), defaultTimeZone: "America/Sao_Paulo",
  };
  return { value, memberUses, storeUses, record, hit };
}

describe("memberHistory", () => {
  it("reads the card of the session, never an id from the query", async () => {
    const d = deps();
    const result = await memberHistory(d.value, member, { memberId: "someone-else", schoolId: "other", pagina: "2" });
    expect(result.success).toBe(true);
    expect(d.memberUses).toHaveBeenCalledWith(member, CARD, 20, 20);
  });

  it("is not found on a profile without a card", async () => {
    const d = deps();
    const result = await memberHistory(d.value, { accountId: "a", card: null }, {});
    expect(result).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(d.memberUses).not.toHaveBeenCalled();
  });

  it("counts pages from what can be listed, at least one", async () => {
    const d = deps({ memberUses: async () => ({ ...emptyMember, listed: 41 }) });
    expect(await memberHistory(d.value, member, {})).toMatchObject({ success: true, data: { page: 1, pageCount: 3 } });
    expect(await memberHistory(deps().value, member, {})).toMatchObject({ success: true, data: { pageCount: 1 } });
  });
});

describe("storeHistory", () => {
  it("reads the store of the profile and the default range in the store zone", async () => {
    const d = deps();
    await storeHistory(d.value, owner, { partnerId: "p-other", de: undefined });
    expect(d.storeUses).toHaveBeenCalledWith(owner, "p-1", { from: "2026-10-17", to: "2026-11-15", timeZone: "America/Sao_Paulo", status: undefined }, 50, 0);
  });

  it("turns the page into an offset and carries the status filter", async () => {
    const d = deps();
    await storeHistory(d.value, owner, { de: "2026-11-01", ate: "2026-11-10", situacao: "cancelled", pagina: "3" });
    expect(d.storeUses).toHaveBeenCalledWith(owner, "p-1", { from: "2026-11-01", to: "2026-11-10", timeZone: "America/Sao_Paulo", status: "cancelled" }, 50, 100);
  });

  it("tells the screen when the typed range was not used", async () => {
    const result = await storeHistory(deps().value, owner, { de: "2026-12-01", ate: "2026-11-01" });
    expect(result).toMatchObject({ success: true, data: { period: { fellBack: true, from: "2026-10-17" } } });
  });

  it("is not found for an owner with no store", async () => {
    const d = deps();
    expect(await storeHistory(d.value, { ...owner, partnerId: null }, {})).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(d.storeUses).not.toHaveBeenCalled();
  });
});

describe("storeHistoryExport", () => {
  it("asks the database for one row more than the file carries, and never more", async () => {
    const d = deps();
    await storeHistoryExport(d.value, owner, {});
    expect(d.storeUses).toHaveBeenCalledTimes(1);
    expect(d.storeUses.mock.calls[0]?.slice(3)).toEqual([EXPORT_MAX_ROWS + 1, 0]);
  });

  it("cuts at the limit and says so in the file", async () => {
    const rows = Array.from({ length: EXPORT_MAX_ROWS + 1 }, (_, i) => row(i));
    const d = deps({ storeUses: async () => ({ ...emptyStore, rows }) });
    const result = await storeHistoryExport(d.value, owner, {});
    if (!result.success) throw new Error("expected success");
    const lines = result.data.csv.replace(/^﻿/, "").split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(1 + EXPORT_MAX_ROWS + 1);
    expect(lines.at(-1)).toContain("Lista cortada");
    expect(result.data.csv).not.toContain(`X-${EXPORT_MAX_ROWS};`);
  });

  it("carries no notice when everything fits, and names the file after the range", async () => {
    const d = deps({ storeUses: async () => ({ ...emptyStore, rows: [row(1)] }) });
    const result = await storeHistoryExport(d.value, owner, { de: "2026-11-01", ate: "2026-11-10" });
    if (!result.success) throw new Error("expected success");
    expect(result.data.filename).toBe("historico-loja-2026-11-01-a-2026-11-10.csv");
    expect(result.data.csv).not.toContain("Lista cortada");
  });

  it("is limited per account: refused, recorded, and the database is never read", async () => {
    const d = deps({ allowed: false });
    const result = await storeHistoryExport(d.value, owner, {});
    expect(result).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.storeUses).not.toHaveBeenCalled();
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.history_export", actorAccountId: "a-2", statusCode: 429 }));
    expect(d.hit.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ key: "a-2", rule: expect.objectContaining({ limit: 10, windowSeconds: 300 }) })]);
  });

  it("is not found for an owner with no store, before spending the limit", async () => {
    const d = deps();
    expect(await storeHistoryExport(d.value, { ...owner, partnerId: null }, {})).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(d.hit).not.toHaveBeenCalled();
  });
});
