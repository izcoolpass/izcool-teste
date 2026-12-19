import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { cancelUse, confirmUse, currentAttendant, endShift, lookupMember, recentUses, startShift } from "@/modules/counter/application/counter";
import { counterPhotoFile } from "@/modules/counter/application/photo";
import type { Attendant, ConfirmOutcome, CounterDeps, LookupOutcome } from "@/modules/counter/application/ports";
import { PHOTO_PATH_PREFIX, SHIFT_IDLE_MS, type Shift } from "@/modules/counter/domain/shift";

const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const STAFF = "33333333-3333-4333-8333-333333333333";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const BENEFIT = "55555555-5555-4555-8555-555555555555";
const PHOTO = "66666666-6666-4666-8666-666666666666";
const NOW = 1_900_000_000_000;
const actor = { accountId: ACCOUNT, requestIp: "203.0.113.9", partnerId: PARTNER };
const ana: Attendant = { id: STAFF, name: "Ana", locationId: null };

const approved: ConfirmOutcome = { approved: true, redemptionId: "r1", saving: { savedCents: 1000, baseCents: 5000, mode: "estimated" }, duplicate: false, courtesy: false };
const confirmForm = (extra: Record<string, string> = {}) => ({ memberId: MEMBER, benefitId: BENEFIT, method: "member_code", photoChecked: "on", purchase: "", courtesy: "", ...extra });

function deps(options: { shift?: Partial<Shift> | null; attendant?: Attendant | null; pin?: Attendant | null; exhausted?: boolean; locksAfterFailure?: boolean; hitsBlocked?: boolean; lookup?: LookupOutcome; confirm?: ConfirmOutcome; cancel?: "ok" | "not_found" | "too_late"; photo?: Uint8Array<ArrayBuffer> | null } = {}) {
  const shift: Shift | null = options.shift === null ? null : { origin: { kind: "account", id: ACCOUNT }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW - 1000, lastAt: NOW - 1000, ...options.shift };
  let hits = 0;
  const d = {
    store: {
      attendantByPin: vi.fn(async () => (options.pin === undefined ? ana : options.pin)),
      attendant: vi.fn(async () => (options.attendant === undefined ? ana : options.attendant)),
      lookup: vi.fn(async () => options.lookup ?? ({ cards: [{ memberId: MEMBER, photoId: PHOTO, name: "Maria", code: "KNN-7F4K2", problems: [], missingPhoto: null, offers: [] }] } as unknown as LookupOutcome)),
      confirm: vi.fn(async () => options.confirm ?? approved),
      cancel: vi.fn(async () => options.cancel ?? "ok"),
      recent: vi.fn(async () => []),
      offerBoard: vi.fn(async () => ({ schools: [], offers: [], seenAt: null })),
      markOffersSeen: vi.fn(async () => undefined),
    },
    shifts: { read: vi.fn(async () => shift), write: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) },
    pinDigest: vi.fn((partnerId: string, pin: string) => `${partnerId}:${pin}`),
    inputDigest: vi.fn(() => "input-digest"),
    cpfDigest: vi.fn((cpf: string) => `cpf:${cpf}`),
    photoLink: vi.fn((photoId: string) => `${PHOTO_PATH_PREFIX}/${photoId}`),
    parsePhotoLink: vi.fn((token: string) => (token === "ok" ? { photoId: PHOTO, partnerId: PARTNER, staffId: STAFF, expiresAt: NOW + 60_000 } : null)),
    readPhoto: vi.fn(async () => (options.photo === undefined ? new Uint8Array([1, 2, 3]) : options.photo)),
    now: () => NOW,
    limiter: {
      hit: vi.fn(async (_checks: readonly RateCheck[]) => {
        hits += 1;
        return { allowed: !options.hitsBlocked, retryAfterSeconds: 120 };
      }),
      // Open until `exhausted`; after a wrong PIN has been counted (a `hit`), closed when `locksAfterFailure`.
      peek: vi.fn(async (_checks: readonly RateCheck[]) => ({ allowed: !(options.exhausted || (options.locksAfterFailure && hits > 0)), retryAfterSeconds: 120 })),
    },
    events: { record: vi.fn(async () => undefined) },
  };
  return d as unknown as CounterDeps & typeof d;
}

describe("startShift (US8.1)", () => {
  it("opens a shift with the PIN of an active attendant, spends nothing from the budget and uses the digest bound to the store", async () => {
    const d = deps();
    expect(await startShift(d, actor, { pin: "4827" })).toEqual({ success: true, data: { attendant: "Ana" } });
    expect(d.store.attendantByPin).toHaveBeenCalledWith(PARTNER, `${PARTNER}:4827`, null);
    expect(d.shifts.write).toHaveBeenCalledWith({ origin: { kind: "account", id: ACCOUNT }, partnerId: PARTNER, staffId: STAFF, startedAt: NOW, lastAt: NOW });
    expect(d.limiter.peek).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ key: PARTNER }), expect.objectContaining({ key: ACCOUNT })]), { failClosed: true });
    expect(d.limiter.hit).not.toHaveBeenCalled();
    expect(d.events.record).not.toHaveBeenCalled();
  });

  it("only a WRONG PIN counts against the store's budget; it says nothing about which PINs exist", async () => {
    const d = deps({ pin: null });
    expect(await startShift(d, actor, { pin: "0000" })).toMatchObject({ success: false, error: { code: "FORBIDDEN", message: "PIN incorreto." } });
    expect(d.shifts.write).not.toHaveBeenCalled();
    expect(d.limiter.hit).toHaveBeenCalledTimes(1);
    expect(d.limiter.hit).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ key: PARTNER }), expect.objectContaining({ key: ACCOUNT })]), { failClosed: true });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_failed", partnerId: PARTNER }));
    expect(d.events.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_lockout" }));
  });

  it("many attendants opening shifts with the right PIN never exhaust anything", async () => {
    const d = deps();
    for (let i = 0; i < 25; i += 1) expect(await startShift(d, actor, { pin: "4827" })).toMatchObject({ success: true });
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("the failure that fills the budget starts the lockout: one critical alert, once", async () => {
    const d = deps({ pin: null, locksAfterFailure: true });
    expect(await startShift(d, actor, { pin: "0000" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.pin_lockout", severity: "critical" }));
    // From now on the budget is read first: the PIN is not even looked at, and no second alert is raised.
    const before = d.events.record.mock.calls.length;
    expect(await startShift(d, actor, { pin: "4827" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.store.attendantByPin).toHaveBeenCalledTimes(1);
    expect(d.events.record.mock.calls.length).toBe(before);
  });

  it("a locked counter answers before the PIN is read and counts nothing more", async () => {
    const d = deps({ exhausted: true });
    expect(await startShift(d, actor, { pin: "4827" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("only the store's device, and only four digits (a malformed PIN is not a guess and costs nothing)", async () => {
    const d = deps();
    expect(await startShift(d, { ...actor, partnerId: null }, { pin: "4827" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.limiter.peek).not.toHaveBeenCalled();
    for (const pin of ["123", "12345", "abcd", " 482"]) expect(await startShift(d, actor, { pin })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.store.attendantByPin).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });
});

describe("the live shift", () => {
  it("is valid for this device, this store and this account, and while the attendant is still active", async () => {
    expect(await currentAttendant(deps(), actor)).toEqual(ana);
    expect(await currentAttendant(deps({ shift: null }), actor)).toBeNull();
    expect(await currentAttendant(deps({ shift: { origin: { kind: "account", id: "99999999-9999-4999-8999-999999999999" } } }), actor)).toBeNull();
    expect(await currentAttendant(deps({ shift: { partnerId: "99999999-9999-4999-8999-999999999999" } }), actor)).toBeNull();
    expect(await currentAttendant(deps({ shift: { lastAt: NOW - SHIFT_IDLE_MS - 1 } }), actor)).toBeNull();
    expect(await currentAttendant(deps({ attendant: null }), actor)).toBeNull();
    expect(await currentAttendant(deps(), { ...actor, partnerId: null })).toBeNull();
  });

  it("every action extends it; an ended shift clears the cookie and asks for the PIN", async () => {
    const live = deps();
    await lookupMember(live, actor, { input: "KNN-7F4K2" });
    expect(live.shifts.write).toHaveBeenCalledWith(expect.objectContaining({ lastAt: NOW }));
    const ended = deps({ shift: { lastAt: NOW - SHIFT_IDLE_MS - 1 } });
    expect(await lookupMember(ended, actor, { input: "KNN-7F4K2" })).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
    expect(ended.shifts.clear).toHaveBeenCalled();
    expect(ended.store.lookup).not.toHaveBeenCalled();
    expect(await endShift(live)).toEqual({ success: true, data: { ended: true } });
    expect(live.shifts.clear).toHaveBeenCalled();
  });
});

describe("lookupMember (US8.2)", () => {
  it("answers with the cards and a photo link bound to the store and the attendant, never the photo id", async () => {
    const d = deps();
    const result = await lookupMember(d, actor, { input: "knn 7f4k2" });
    expect(result).toMatchObject({ success: true, data: { cards: [{ memberId: MEMBER, photoUrl: `${PHOTO_PATH_PREFIX}/${PHOTO}` }] } });
    expect(JSON.stringify(result)).not.toContain('"photoId"');
    expect(d.store.lookup).toHaveBeenCalledWith(expect.objectContaining({ partnerId: PARTNER }), ana, { kind: "member_code", code: "KNN-7F4K2" }, { input: "input-digest", cpf: null });
    expect(d.photoLink).toHaveBeenCalledWith(PHOTO, PARTNER, STAFF);
  });

  it("tells the photo notices only when every card of the lookup is refused for the photo alone", async () => {
    const lonely = { cards: [{ memberId: MEMBER, photoId: null, problems: ["foto_pendente"], missingPhoto: "pending", offers: [] }] } as unknown as LookupOutcome;
    const d = deps({ lookup: lonely });
    const send = vi.fn();
    d.photoNotices = { send };
    await lookupMember(d, actor, { input: "KNN-7F4K2" });
    expect(send).toHaveBeenCalledWith([MEMBER]);
    const fine = deps();
    fine.photoNotices = { send };
    send.mockClear();
    await lookupMember(fine, actor, { input: "KNN-7F4K2" });
    expect(send).not.toHaveBeenCalled();
  });

  it("a CPF is searched by the members' digest and logged by the other one", async () => {
    const d = deps();
    await lookupMember(d, actor, { input: "529.982.247-25" });
    expect(d.cpfDigest).toHaveBeenCalledWith("52998224725");
    expect(d.store.lookup).toHaveBeenCalledWith(expect.anything(), ana, { kind: "cpf", cpf: "52998224725" }, { input: "input-digest", cpf: "cpf:52998224725" });
  });

  it("an invalid input never reaches the store and does not say whether anyone exists", async () => {
    const d = deps();
    expect(await lookupMember(d, actor, { input: "123" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { input: [expect.any(String)] } } });
    expect(d.store.lookup).not.toHaveBeenCalled();
  });

  it("a blocked attendant gets RATE_LIMITED and security gets a critical alert with no personal data", async () => {
    const d = deps({ lookup: { blocked: { retryAfterSeconds: 600, reason: "misses" } } });
    expect(await lookupMember(d, actor, { input: "KNN-7F4K2" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 600 } });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "counter.scan_blocked", severity: "critical", metadata: { reason: "misses", staff: STAFF } }));
  });
});

describe("confirmUse (US8.3)", () => {
  it("records the use when the photo was checked", async () => {
    const d = deps();
    expect(await confirmUse(d, actor, confirmForm({ purchase: "80,50" }))).toEqual({ success: true, data: approved });
    expect(d.store.confirm).toHaveBeenCalledWith(expect.anything(), ana, { memberId: MEMBER, benefitId: BENEFIT, method: "member_code", photoChecked: true, purchaseCents: 8050, courtesy: false });
  });

  it("refuses without the photo check, with a bad purchase or ids, before the store is asked", async () => {
    const d = deps();
    expect((await confirmUse(deps(), actor, confirmForm({ photoChecked: "", courtesy: "on" }))).success).toBe(true);
    expect(await confirmUse(deps({ confirm: { rejected: "photo_unchecked" } }), actor, confirmForm({ photoChecked: "", courtesy: "on" }))).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await confirmUse(d, actor, confirmForm({ photoChecked: "" }))).toMatchObject({ success: false, error: { fields: { photoChecked: [expect.stringContaining("foto")] } } });
    expect(await confirmUse(d, actor, confirmForm({ purchase: "abc" }))).toMatchObject({ success: false, error: { fields: { purchase: [expect.any(String)] } } });
    expect(await confirmUse(d, actor, confirmForm({ memberId: "x" }))).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(await confirmUse(d, actor, confirmForm({ method: "qr" }))).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.store.confirm).not.toHaveBeenCalled();
  });

  it("a verdict that flipped is data (the screen turns red); a request that cannot be honoured is an error with a message", async () => {
    const flipped: ConfirmOutcome = { approved: false, reason: "limite_atingido", nextAt: "2030-06-11T03:00:00.000Z", detail: null };
    expect(await confirmUse(deps({ confirm: flipped }), actor, confirmForm())).toEqual({ success: true, data: flipped });
    expect(await confirmUse(deps({ confirm: { rejected: "purchase_required" } }), actor, confirmForm())).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", fields: { purchase: [expect.any(String)] } } });
    expect(await confirmUse(deps({ confirm: { rejected: "courtesy_used" } }), actor, confirmForm({ courtesy: "on" }))).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("cortesia") } });
    expect(await confirmUse(deps({ confirm: { rejected: "benefit_not_found" } }), actor, confirmForm())).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("an attendant suspended mid-shift (or a paused store) sends the screen back to the PIN pad", async () => {
    const d = deps({ confirm: { rejected: "no_shift" } });
    expect(await confirmUse(d, actor, confirmForm())).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED", message: expect.stringContaining("PIN") } });
    expect(d.shifts.clear).toHaveBeenCalled();
  });

  it("passes the courtesy request through, and past the write budget it answers RATE_LIMITED", async () => {
    const d = deps();
    await confirmUse(d, actor, confirmForm({ courtesy: "on" }));
    expect(d.store.confirm).toHaveBeenCalledWith(expect.anything(), ana, expect.objectContaining({ courtesy: true }));
    const limited = deps({ hitsBlocked: true });
    expect(await confirmUse(limited, actor, confirmForm())).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(limited.store.confirm).not.toHaveBeenCalled();
  });
});

describe("cancelUse (US8.5) and the list", () => {
  it("needs a reason; the store decides who and when", async () => {
    const d = deps();
    const id = "77777777-7777-4777-8777-777777777777";
    expect(await cancelUse(d, actor, { redemptionId: id, reason: "  " })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { reason: [expect.any(String)] } } });
    expect(await cancelUse(d, actor, { redemptionId: id, reason: "Cliente desistiu" })).toEqual({ success: true, data: { cancelled: true } });
    expect(d.store.cancel).toHaveBeenCalledWith(expect.anything(), ana, id, "Cliente desistiu");
    expect(await cancelUse(deps({ cancel: "not_found" }), actor, { redemptionId: id, reason: "Motivo" })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await cancelUse(deps({ cancel: "too_late" }), actor, { redemptionId: id, reason: "Motivo" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("24 horas") } });
    expect(await cancelUse(d, actor, { redemptionId: "x", reason: "Motivo" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("the list needs a live shift", async () => {
    expect(await recentUses(deps(), actor)).toEqual({ success: true, data: [] });
    expect(await recentUses(deps({ shift: null }), actor)).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
  });
});

describe("counterPhotoFile (US8.2)", () => {
  it("serves the photo only with a live shift of the same attendant, a good link and an active attendant", async () => {
    expect(await counterPhotoFile(deps(), actor, "ok")).toEqual({ success: true, data: { webp: new Uint8Array([1, 2, 3]) } });
    expect(await counterPhotoFile(deps(), actor, "forged")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await counterPhotoFile(deps({ shift: null }), actor, "ok")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await counterPhotoFile(deps({ shift: { staffId: "99999999-9999-4999-8999-999999999999" } }), actor, "ok")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await counterPhotoFile(deps({ shift: { lastAt: NOW - SHIFT_IDLE_MS - 1 } }), actor, "ok")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await counterPhotoFile(deps({ attendant: null }), actor, "ok")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await counterPhotoFile(deps({ photo: null }), actor, "ok")).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("a link for another store, or one that expired, is not found", async () => {
    const other = deps();
    other.parsePhotoLink.mockReturnValueOnce({ photoId: PHOTO, partnerId: "99999999-9999-4999-8999-999999999999", staffId: STAFF, expiresAt: NOW + 60_000 });
    expect(await counterPhotoFile(other, actor, "ok")).toMatchObject({ success: false });
    const expired = deps();
    expired.parsePhotoLink.mockReturnValueOnce({ photoId: PHOTO, partnerId: PARTNER, staffId: STAFF, expiresAt: NOW });
    expect(await counterPhotoFile(expired, actor, "ok")).toMatchObject({ success: false });
    expect(await counterPhotoFile(deps(), { ...actor, partnerId: null }, "ok")).toMatchObject({ success: false });
  });
});
