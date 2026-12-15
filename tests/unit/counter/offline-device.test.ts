import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isNetworkDown, setNetworkDown, signalNetworkDown } from "@/modules/counter/ui/network-down";
import type { OfflineSnapshot } from "@/modules/counter/application/offline";
import { groupByToken, mergeSummaries, removeBatch, splitExpired, canRegister, formatTimeLeft, hashCode, lookupOffline, offersFor, removeAnswered, syncSummaryText, timeLeftMs, type PendingUse } from "@/modules/counter/ui/offline-logic";

const key = randomBytes(32);
const keyText = key.toString("base64url");
const hash = (code: string) => createHmac("sha256", key).update(code).digest("base64url");
const NOW = Date.parse("2026-12-01T12:00:00Z");

const snapshot: OfflineSnapshot = {
  disabled: false, snapshotKey: keyText, syncToken: "kid.token", issuedAt: "2026-12-01T12:00:00Z", expiresAt: "2026-12-02T12:00:00Z", shiftEndsAt: "2026-12-01T20:00:00Z",
  attendant: { id: "staff-1", name: "Sérgio" },
  members: [{ h: hash("KNN-7F4K2"), n: "Ana", k: "student", v: "2027-01-31", s: 0 }, { h: hash("KNN-8H3M4"), n: "Bruno", k: "employee", v: null, s: 1 }],
  offers: [
    { benefitId: "b1", title: "Almoço", offerType: "discount", discountText: "20%", rulesText: "", audience: ["alunos", "funcionarios", "dependentes_alunos", "dependentes_funcionarios"], schoolRef: 0 },
    { benefitId: "b2", title: "Só alunos", offerType: "discount", discountText: "10%", rulesText: "", audience: ["alunos"], schoolRef: 0 },
    { benefitId: "b3", title: "Só funcionários", offerType: "discount", discountText: "10%", rulesText: "", audience: ["funcionarios", "dependentes_funcionarios"], schoolRef: 0 },
    { benefitId: "b4", title: "Outra escola", offerType: "discount", discountText: "5%", rulesText: "", audience: ["alunos", "funcionarios", "dependentes_alunos", "dependentes_funcionarios"], schoolRef: 1 },
  ],
};

const item = (clientId: string, syncToken = "tok-1", issuedAt = "2026-12-01T10:00:00Z"): PendingUse => ({ clientId, code: "KNN-7F4K2", benefitId: "b1", at: "2026-12-01T12:00:00Z", staffId: "staff-1", syncToken, issuedAt, shiftEndsAt: "2026-12-01T20:00:00Z" });

describe("hash and lookup", () => {
  it("matches the server HMAC", async () => {
    expect(await hashCode(keyText, "KNN-7F4K2")).toBe(hash("KNN-7F4K2"));
  });
  it("finds a code typed loosely", async () => {
    const r = await lookupOffline(snapshot, " knn7f4k2 ");
    expect(r.kind).toBe("found");
    if (r.kind === "found") expect(r.member.n).toBe("Ana");
  });
  it("not found, invalid and CPF", async () => {
    expect((await lookupOffline(snapshot, "KNN-ZZZZZ")).kind).toBe("not_found");
    expect((await lookupOffline(snapshot, "???")).kind).toBe("invalid");
    expect((await lookupOffline(snapshot, "529.982.247-25")).kind).toBe("needs_internet");
  });
});

describe("offersFor", () => {
  it("keeps the member's school and audience", () => {
    expect(offersFor(snapshot, { k: "student", s: 0 }).map((o) => o.benefitId)).toEqual(["b1", "b2"]);
    expect(offersFor(snapshot, { k: "employee", s: 0 }).map((o) => o.benefitId)).toEqual(["b1", "b3"]);
    expect(offersFor(snapshot, { k: "employee", s: 1 }).map((o) => o.benefitId)).toEqual(["b4"]);
  });
});

describe("limits", () => {
  it("time left is the earlier of expiry and shift end", () => {
    expect(timeLeftMs(snapshot, NOW)).toBe(8 * 3_600_000);
    expect(timeLeftMs(snapshot, Date.parse("2026-12-01T21:00:00Z"))).toBe(0);
  });
  it("registers until 50 pending or the end", () => {
    expect(canRegister(snapshot, 49, NOW)).toBe(true);
    expect(canRegister(snapshot, 50, NOW)).toBe(false);
    expect(canRegister(snapshot, 0, Date.parse("2026-12-01T20:00:00Z"))).toBe(false);
  });
  it("formats the time left", () => {
    expect(formatTimeLeft(30_000)).toBe("menos de 1 min");
    expect(formatTimeLeft(12 * 60_000)).toBe("12 min");
    expect(formatTimeLeft(200 * 60_000)).toBe("3 h 20 min");
    expect(formatTimeLeft(120 * 60_000)).toBe("2 h");
  });
});

describe("sync results", () => {
  const summary = { approved: 1, refused: 2, results: [
    { clientId: "a", result: "approved" as const },
    { clientId: "b", result: "refused" as const, reason: "suspensa" as never, message: "carteirinha suspensa" },
    { clientId: "c", result: "refused" as const, reason: "suspensa" as never, message: "carteirinha suspensa" },
  ] };
  it("clears answered items and keeps the rest", () => {
    expect(removeAnswered([item("a"), item("b"), item("c"), item("d")], summary).map((p) => p.clientId)).toEqual(["d"]);
  });
  it("writes the summary once per reason", () => {
    expect(syncSummaryText(summary)).toBe("1 aprovado, 2 recusados: carteirinha suspensa");
    expect(syncSummaryText({ approved: 3, refused: 0, results: [] })).toBe("3 aprovados, 0 recusados");
  });
});

describe("grouping by list token", () => {
  const queue = [item("a", "new", "2026-12-01T11:00:00Z"), item("b", "old", "2026-12-01T09:00:00Z"), item("c", "new", "2026-12-01T11:00:00Z")];
  it("sends one batch per token, oldest list first, without per-item proof", () => {
    const batches = groupByToken(queue);
    expect(batches.map((b) => [b.syncToken, b.items.map((i) => i.clientId)])).toEqual([["old", ["b"]], ["new", ["a", "c"]]]);
    expect(batches[0]).toMatchObject({ issuedAt: "2026-12-01T09:00:00Z", shiftEndsAt: "2026-12-01T20:00:00Z", staffId: "staff-1" });
    expect(batches[0]!.items[0]).not.toHaveProperty("syncToken");
  });
  it("a refused batch takes only its own uses out", () => {
    expect(removeBatch(queue, { syncToken: "old" }).map((p) => p.clientId)).toEqual(["a", "c"]);
  });
  it("merges the answers of several batches", () => {
    const one = { approved: 1, refused: 0, results: [{ clientId: "a", result: "approved" as const }] };
    expect(mergeSummaries([one, one])).toMatchObject({ approved: 2, refused: 0 });
  });
});

describe("expired lists", () => {
  it("drops uses whose list is over 24 h old and keeps the rest", () => {
    const { valid, expired } = splitExpired([item("a", "t1", "2026-11-30T11:00:00Z"), item("b", "t2", "2026-11-30T13:00:00Z")], NOW);
    expect(expired.map((p) => p.clientId)).toEqual(["a"]);
    expect(valid.map((p) => p.clientId)).toEqual(["b"]);
  });
});

describe("network-down signal", () => {
  it("flags only an UNAVAILABLE answer of an online action", async () => {
    const answer = (code: string) => async () => ({ success: false as const, error: { code, message: "x" } }) as never;
    setNetworkDown(false);
    await signalNetworkDown(answer("FORBIDDEN"))(null, new FormData());
    expect(isNetworkDown()).toBe(false);
    await signalNetworkDown(answer("UNAVAILABLE"))(null, new FormData());
    expect(isNetworkDown()).toBe(true);
    setNetworkDown(false);
  });
});
