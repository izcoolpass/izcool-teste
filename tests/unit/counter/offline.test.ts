import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { getOfflineSnapshot, shapeSnapshot, syncInput, syncOfflineUses } from "@/modules/counter/application/offline";
import type { Attendant, DeviceActor, OfflineData, OfflineDeps, OfflineItemOutcome } from "@/modules/counter/application/ports";
import { firstNameOf, normaliseOfflineCode, offlineAtAccepted, offlineReasonText, refusalSummary, shiftEndsAt, syncTokenFresh } from "@/modules/counter/domain/offline";
import { SHIFT_MAX_MS, type Shift } from "@/modules/counter/domain/shift";
import { hashCode, newSnapshotKey } from "@/modules/counter/infrastructure/offline-crypto";

vi.mock("server-only", () => ({}));

const PARTNER = "22222222-2222-4222-8222-222222222222";
const STAFF = "33333333-3333-4333-8333-333333333333";
const DEVICE = "88888888-8888-4888-8888-888888888888";
const NOW = 1_900_000_000_000;
const actor: DeviceActor = { deviceId: DEVICE, linkId: "77777777-7777-4777-8777-777777777777", requestIp: null, partnerId: PARTNER };
const ana: Attendant = { id: STAFF, name: "Ana", locationId: null };
const shift: Shift = { origin: { kind: "device", id: DEVICE }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW - 60_000, lastAt: NOW - 1000 };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const data: OfflineData = {
  cards: [
    { code: "KNN-7F4K2", firstName: "Maria", kind: "student", dependent: false, validUntil: "2027-01-31", schoolId: "s1" },
    { code: "KNN-AAAA2", firstName: "João", kind: "employee", dependent: false, validUntil: null, schoolId: "s2" },
  ],
  offers: [{ benefitId: uuid(1), schoolId: "s2", title: "Almoço", offerType: "permanente", discountText: "20% de desconto", rulesText: "1 uso por dia", audience: ["alunos", "funcionarios"] }],
};

const ISSUED = new Date(NOW - 3_600_000).toISOString();
const SHIFT_END = new Date(NOW + 3_600_000).toISOString();
const TOKEN = "k1.valid-token-value";

function deps(over: Partial<{ snapshot: OfflineData | null; shift: Shift | null; blocked: boolean; results: OfflineItemOutcome[]; attendant: Attendant | null }> = {}) {
  const sync = vi.fn(async (_d: DeviceActor, _a: Attendant, item: { clientId: string }, _out?: boolean) => over.results?.shift() ?? ({ clientId: item.clientId, result: "approved", duplicate: false } as OfflineItemOutcome));
  const d = {
    store: { attendant: vi.fn(async () => (over.attendant === undefined ? ana : over.attendant)) },
    shifts: { read: vi.fn(async () => (over.shift === undefined ? shift : over.shift)), write: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) },
    now: () => NOW,
    limiter: { hit: vi.fn(async (_c: readonly RateCheck[]) => ({ allowed: !over.blocked, retryAfterSeconds: 60 })), peek: vi.fn() },
    events: { record: vi.fn() },
    inputDigest: vi.fn((t: { code?: string }) => `digest:${t.code}`),
    offline: { snapshotData: vi.fn(async () => (over.snapshot === undefined ? data : over.snapshot)), syncItem: sync, notifyRefused: vi.fn(async () => undefined), recordSync: vi.fn(async () => undefined) },
    newSnapshotKey: () => "a2V5a2V5a2V5",
    hashCode,
    signSyncToken: vi.fn((deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string) => `k1.${deviceId}.${staffId}.${issuedAt}.${shiftEndsAt}`),
    verifySyncToken: vi.fn((token: string, deviceId: string, _staff: string, _issued: string, shiftEndsAt: string) => token === TOKEN && deviceId === DEVICE && shiftEndsAt === SHIFT_END),
  };
  return { d: d as unknown as OfflineDeps, sync, raw: d };
}

describe("code normalisation and HMAC", () => {
  it("reads the code like the counter and refuses a CPF", () => {
    expect(normaliseOfflineCode("knn 7f4k2")).toBe("KNN-7F4K2");
    expect(normaliseOfflineCode("KNN7F4K2")).toBe("KNN-7F4K2");
    expect(normaliseOfflineCode("529.982.247-25")).toBeNull();
    expect(normaliseOfflineCode("nada")).toBeNull();
  });

  it("the hash is base64url HMAC-SHA256 that a browser can reproduce, and differs per key", async () => {
    const key = newSnapshotKey();
    expect(Buffer.from(key, "base64url")).toHaveLength(32);
    const h = hashCode(key, "KNN-7F4K2");
    const subtle = await crypto.subtle.importKey("raw", Buffer.from(key, "base64url"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const web = Buffer.from(await crypto.subtle.sign("HMAC", subtle, new TextEncoder().encode("KNN-7F4K2"))).toString("base64url");
    expect(h).toBe(web);
    expect(hashCode(newSnapshotKey(), "KNN-7F4K2")).not.toBe(h);
  });
});

describe("snapshot", () => {
  it("shapes members as {h,n,k,v,s} only, with no code, CPF, full name or id", () => {
    const view = shapeSnapshot({ hashCode }, data, "a2V5a2V5a2V5");
    expect(view.members).toHaveLength(2);
    for (const m of view.members) expect(Object.keys(m).sort()).toEqual(["h", "k", "n", "s", "v"]);
    expect(view.members[0]).toMatchObject({ n: "Maria", k: "student", v: "2027-01-31", s: 0 });
    expect(view.members[1]).toMatchObject({ n: "João", k: "employee", v: null, s: 1 });
    expect(view.offers[0]!.schoolRef).toBe(1);
    expect(JSON.stringify(view)).not.toMatch(/KNN-|cpf/i);
  });

  it("answers the list with a 24 h expiry, the shift end and the attendant, and extends the shift", async () => {
    const { d, raw } = deps();
    const r = await getOfflineSnapshot(d, actor);
    expect(r).toMatchObject({ success: true, data: { disabled: false, issuedAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 86_400_000).toISOString(), shiftEndsAt: new Date(shift.startedAt + SHIFT_MAX_MS).toISOString(), attendant: { id: STAFF, name: "Ana" } } });
    expect(r).toMatchObject({ data: { syncToken: `k1.${DEVICE}.${STAFF}.${new Date(NOW).toISOString()}.${new Date(shift.startedAt + SHIFT_MAX_MS).toISOString()}` } });
    expect(raw.shifts.write).toHaveBeenCalledTimes(1);
  });

  it("answers disabled when the store has it off; refuses without a shift, on the owner's session and over the rate limit", async () => {
    expect(await getOfflineSnapshot(deps({ snapshot: null }).d, actor)).toEqual({ success: true, data: { disabled: true } });
    expect(await getOfflineSnapshot(deps({ shift: null }).d, actor)).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
    expect(await getOfflineSnapshot(deps().d, { accountId: "a", requestIp: null, partnerId: PARTNER })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await getOfflineSnapshot(deps({ blocked: true }).d, actor)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
  });
});

describe("limits and item validation", () => {
  const ISS = NOW - 3_600_000;
  it("accepts a use up to 24 h old, 5 minutes ahead and inside its list's 24 h; nothing else", () => {
    const END = NOW + 86_400_000;
    expect(offlineAtAccepted(NOW - 86_400_000, NOW, NOW - 86_400_000, END)).toBe(true);
    expect(offlineAtAccepted(NOW - 86_400_001, NOW, NOW - 90_000_000, END)).toBe(false);
    expect(offlineAtAccepted(NOW + 300_000, NOW, ISS, END)).toBe(true);
    expect(offlineAtAccepted(NOW + 300_001, NOW, ISS, END)).toBe(false);
    expect(offlineAtAccepted(ISS - 1, NOW, ISS, END)).toBe(false);
    expect(offlineAtAccepted(ISS + 86_400_001, ISS + 86_400_001, ISS, END)).toBe(false);
    // nothing after the shift's end, even when it is inside the 24 h
    expect(offlineAtAccepted(NOW - 1000, NOW, ISS, NOW - 1000)).toBe(true);
    expect(offlineAtAccepted(NOW - 999, NOW, ISS, NOW - 1000)).toBe(false);
    expect(shiftEndsAt({ startedAt: 5 })).toBe(5 + SHIFT_MAX_MS);
  });

  it("the sync token lives 24 h after the list was issued", () => {
    expect(syncTokenFresh(NOW - 86_400_000, NOW)).toBe(true);
    expect(syncTokenFresh(NOW - 86_400_001, NOW)).toBe(false);
    expect(syncTokenFresh(NOW + 600_000, NOW)).toBe(false);
  });

  const item = (n: number, extra: object = {}) => ({ clientId: uuid(n), code: "KNN-7F4K2", benefitId: uuid(900), at: new Date(NOW).toISOString(), ...extra });
  const batch = (items: unknown[], extra: object = {}) => ({ syncToken: TOKEN, issuedAt: ISSUED, shiftEndsAt: SHIFT_END, staffId: STAFF, items, ...extra });
  it("validates the batch: token, issuedAt, staff once; 1 to 50 items, uuids, ISO date, integer purchase, no repeated client id", () => {
    expect(syncInput.safeParse(batch([item(1), item(2, { purchaseCents: 4590 })])).success).toBe(true);
    expect(syncInput.safeParse({ items: [item(1)] }).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1)], { staffId: "x" })).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1)], { issuedAt: "ontem" })).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1)], { shiftEndsAt: "amanhã" })).success).toBe(false);
    expect(syncInput.safeParse({ syncToken: TOKEN, issuedAt: ISSUED, staffId: STAFF, items: [item(1)] }).success).toBe(false);
    expect(syncInput.safeParse(batch([])).success).toBe(false);
    expect(syncInput.safeParse(batch(Array.from({ length: 51 }, (_, i) => item(i + 1)))).success).toBe(false);
    expect(syncInput.safeParse(batch(Array.from({ length: 50 }, (_, i) => item(i + 1)))).success).toBe(true);
    expect(syncInput.safeParse(batch([item(1), item(1)])).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1, { clientId: "x" })])).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1, { at: "ontem" })])).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1, { purchaseCents: -1 })])).success).toBe(false);
    expect(syncInput.safeParse(batch([item(1, { purchaseCents: 1.5 })])).success).toBe(false);
    expect(firstNameOf("  Maria  da Silva ")).toBe("Maria");
  });
});

describe("sync", () => {
  const at = (n: number, ms: number) => ({ clientId: uuid(n), code: "KNN-7F4K2", benefitId: uuid(900), at: new Date(ms).toISOString() });
  const batch = (items: unknown[], extra: object = {}) => ({ syncToken: TOKEN, issuedAt: ISSUED, shiftEndsAt: SHIFT_END, staffId: STAFF, items, ...extra });

  it("goes in chronological order, flags out-of-window items, maps the answers and sends ONE summary per school", async () => {
    const { d, sync, raw } = deps({
      results: [
        { clientId: uuid(1), result: "refused", reason: "offline_expired", duplicate: false, refusedCard: { schoolId: "s1", code: "KNN-7F4K2" } },
        { clientId: uuid(2), result: "refused", reason: "limite_atingido", duplicate: false, refusedCard: { schoolId: "s1", code: "KNN-AAAA2" } },
        { clientId: uuid(3), result: "approved", duplicate: true },
        { clientId: uuid(4), result: "refused", reason: "aluno_suspenso", duplicate: false, refusedCard: { schoolId: "s2", code: "KNN-BBBB3" } },
      ],
    });
    const r = await syncOfflineUses(d, actor, batch([at(3, NOW - 1000), at(2, NOW - 2000), at(1, NOW - 90_000_000), at(4, NOW - 500)]));
    // the item before the list's issuedAt is out of the window too
    expect(sync.mock.calls.map((c) => [(c[2] as { clientId: string }).clientId, c[3]])).toEqual([[uuid(1), true], [uuid(2), false], [uuid(3), false], [uuid(4), false]]);
    expect(r).toMatchObject({ success: true, data: { approved: 1, refused: 3 } });
    if (!r.success) throw new Error("unreachable");
    expect(r.data.results[0]).toEqual({ clientId: uuid(1), result: "refused", reason: "offline_expired", message: "uso offline fora do prazo" });
    expect(r.data.results[2]).toEqual({ clientId: uuid(3), result: "approved" });
    expect(JSON.stringify(r.data)).not.toMatch(/schoolId|refusedCard/);
    expect(raw.offline.notifyRefused).toHaveBeenCalledTimes(2);
    expect(raw.offline.notifyRefused).toHaveBeenCalledWith(actor, "s1", 2, "2 uso(s) offline recusado(s): KNN-7F4K2 (uso offline fora do prazo), KNN-AAAA2 (limite de uso atingido)");
    expect(raw.offline.recordSync).toHaveBeenCalledWith(actor, { approved: 1, refused: 3, duplicates: 1 });
  });

  it("refuses the whole batch BEFORE any card is read: wrong or foreign token, tampered shift end, stale list, attendant not on the device", async () => {
    for (const [name, d] of [
      ["wrong token", deps()],
      ["stale list", deps()],
      ["attendant gone", deps({ attendant: null })],
      ["tampered shift end", deps()],
    ] as const) {
      const extra = name === "wrong token" ? { syncToken: "k1.forged-token-value" } : name === "tampered shift end" ? { shiftEndsAt: new Date(NOW + 7_200_000).toISOString() } : name === "stale list" ? { issuedAt: new Date(NOW - 86_400_001).toISOString(), syncToken: TOKEN } : {};
      expect(await syncOfflineUses(d.d, actor, batch([at(1, NOW - 1000)], extra))).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
      expect(d.sync).not.toHaveBeenCalled();
    }
    // a token of another device
    const other = deps();
    expect(await syncOfflineUses(other.d, { ...actor, deviceId: "99999999-9999-4999-8999-999999999999" }, batch([at(1, NOW - 1000)]))).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
    expect(other.sync).not.toHaveBeenCalled();
    expect(other.raw.store.attendant).not.toHaveBeenCalled();
  });

  it("stops the batch on the anti-scan block, keeps what was done, and records the critical event", async () => {
    const { d, sync, raw } = deps({ results: [{ clientId: uuid(1), result: "approved", duplicate: false }, { blocked: { retryAfterSeconds: 600, reason: "misses" } }] });
    const r = await syncOfflineUses(d, actor, batch([at(1, NOW - 3000), at(2, NOW - 2000), at(3, NOW - 1000)]));
    expect(r).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 600 } });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(raw.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.scan_blocked", severity: "critical" }));
    expect(raw.offline.recordSync).toHaveBeenCalledWith(actor, { approved: 1, refused: 0, duplicates: 0 });
  });

  it("rejects bad input and a rate-limited device before touching the store", async () => {
    const bad = deps();
    expect(await syncOfflineUses(bad.d, actor, { items: [{ clientId: "x" }] })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(bad.sync).not.toHaveBeenCalled();
    const limited = deps({ blocked: true });
    expect(await syncOfflineUses(limited.d, actor, batch([at(1, NOW)]))).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(limited.sync).not.toHaveBeenCalled();
  });

  it("the reasons read in pt-BR with no personal data, and the summary is cut to 500 characters", () => {
    expect(offlineReasonText("aluno_suspenso")).toBe("carteirinha suspensa");
    expect(offlineReasonText("nao_encontrado")).toBe("cadastro não encontrado");
    const long = refusalSummary(Array.from({ length: 60 }, (_, i) => ({ code: `KNN-${String(i).padStart(5, "A")}`, reason: "limite_atingido" as const })));
    expect(long.length).toBe(500);
    expect(long.startsWith("60 uso(s) offline recusado(s): KNN-")).toBe(true);
  });
});
