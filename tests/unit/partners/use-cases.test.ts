import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { removeLocation, saveLocation } from "@/modules/partners/application/locations";
import { changePartnershipAsPartner, changePartnershipAsSchool, inviteStore } from "@/modules/partners/application/partnerships";
import type { PartnersDeps, PartnershipStatusName } from "@/modules/partners/application/ports";
import { updatePartnerProfile, uploadPartnerLogo } from "@/modules/partners/application/profile";
import { createStaff, setStaffStatus, showStaffPin } from "@/modules/partners/application/staff";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const PARTNER = "33333333-3333-4333-8333-333333333333";
const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "44444444-4444-4444-8444-444444444444";
const coordinator = { accountId: ACCOUNT, requestIp: "203.0.113.9", schoolId: SCHOOL, isCoordinator: true };
const office = { ...coordinator, isCoordinator: false };
const owner = { accountId: ACCOUNT, requestIp: "203.0.113.9", partnerId: PARTNER };
const nobody = { ...owner, partnerId: null };
const invite = { tradeName: "Cantina Nova", ownerEmail: "dono@loja.com", categoryId: "alimentacao" };
const REASON = "Reforma da loja até janeiro";

function deps(options: { lookup?: Awaited<ReturnType<PartnersDeps["invites"]["ownerLookup"]>>; exhausted?: boolean; current?: PartnershipStatusName } = {}) {
  const d = {
    profile: { update: vi.fn(async () => "ok" as const), setLogo: vi.fn(), isCurrentLogo: vi.fn() },
    locations: { create: vi.fn(async () => ({ id: "loc" })), update: vi.fn(async () => "ok" as const), remove: vi.fn(async () => "ok" as const) },
    staff: {
      create: vi.fn(async () => ({ id: STAFF_ID })), update: vi.fn(), setPin: vi.fn(),
      revealPin: vi.fn(async (): Promise<{ sealed: string | null } | "not_found"> => ({ sealed: `sealed:${PARTNER}:4827` })),
      setStatus: vi.fn(async (): Promise<"ok" | { conflict: Record<string, string[]> }> => "ok"),
    },
    partnerships: {
      change: vi.fn(async (_actor: unknown, _id: string, _side: string, decide: (c: PartnershipStatusName) => PartnershipStatusName | null, _reason: string | null) => {
        const from = options.current ?? "pending";
        const to = decide(from);
        return to ? { from, to } : ("refused" as const);
      }),
    },
    invites: {
      ownerLookup: vi.fn(async () => options.lookup ?? null),
      inviteNew: vi.fn(async () => "ok" as const),
      inviteExisting: vi.fn(async () => "ok" as const),
    },
    authUsers: { ensureUser: vi.fn(async () => "99999999-9999-4999-8999-999999999999") },
    logoFiles: { put: vi.fn(), remove: vi.fn(), read: vi.fn() },
    images: { logo: vi.fn() },
    outbox: { deliverSoon: vi.fn() },
    pinDigest: vi.fn((partnerId: string, pin: string) => `${partnerId}:${pin}`),
    sealPin: vi.fn((partnerId: string, pin: string) => `sealed:${partnerId}:${pin}`),
    openPin: vi.fn((partnerId: string, sealed: string) => (sealed.startsWith(`sealed:${partnerId}:`) ? sealed.slice(-4) : null)),
    newId: () => "55555555-5555-4555-8555-555555555555",
    limiter: { hit: vi.fn(async (_checks: readonly RateCheck[]) => ({ allowed: !options.exhausted, retryAfterSeconds: 90 })) },
    events: { record: vi.fn(async () => undefined) },
  };
  return d as unknown as PartnersDeps & typeof d;
}

describe("inviteStore (US6.1, V04, V12)", () => {
  it("only the coordination invites, before anything is counted or read", async () => {
    const d = deps();
    expect(await inviteStore(d, office, invite)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.limiter.hit).not.toHaveBeenCalled();
    expect(d.invites.ownerLookup).not.toHaveBeenCalled();
  });

  it("in the demo, an e-mail outside @demo.izcool.com.br is refused on the field and creates nothing", async () => {
    const d = deps();
    d.demo = true;
    expect(await inviteStore(d, coordinator, invite)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { ownerEmail: ["Na demonstração, use um e-mail @demo.izcool.com.br."] } } });
    expect(d.authUsers.ensureUser).not.toHaveBeenCalled();
    expect(await inviteStore(d, coordinator, { ...invite, ownerEmail: "Dono@Demo.Izcool.com.br" })).toEqual({ success: true, data: { invited: true } });
    expect(d.authUsers.ensureUser).toHaveBeenCalledTimes(1);
  });

  it("a new e-mail creates the store, the account and the invite, then kicks the outbox", async () => {
    const d = deps();
    expect(await inviteStore(d, coordinator, invite)).toEqual({ success: true, data: { invited: true } });
    expect(d.authUsers.ensureUser).toHaveBeenCalledWith("dono@loja.com", "Cantina Nova");
    expect(d.invites.inviteNew).toHaveBeenCalledWith(invite, { accountId: "99999999-9999-4999-8999-999999999999", isNew: true, needsInvite: true }, coordinator);
    expect(d.outbox.deliverSoon).toHaveBeenCalledTimes(1);
  });

  it("an e-mail that already owns ONE store only creates a pending parceria, and the answer is the same", async () => {
    const d = deps({ lookup: { accountId: "a", status: "active", partnerIds: [PARTNER], otherRoles: false } });
    expect(await inviteStore(d, coordinator, invite)).toEqual({ success: true, data: { invited: true } });
    expect(d.invites.inviteExisting).toHaveBeenCalledWith(PARTNER, coordinator);
    expect(d.invites.inviteNew).not.toHaveBeenCalled();
    expect(d.authUsers.ensureUser).not.toHaveBeenCalled();
  });

  it("an e-mail used by another role, a suspended account or several stores is refused without saying why", async () => {
    for (const lookup of [
      { accountId: "a", status: "active" as const, partnerIds: [], otherRoles: true },
      { accountId: "a", status: "suspended" as const, partnerIds: [PARTNER], otherRoles: false },
      { accountId: "a", status: "active" as const, partnerIds: [PARTNER, SCHOOL], otherRoles: false },
    ]) {
      const d = deps({ lookup });
      const result = await inviteStore(d, coordinator, invite);
      expect(result).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { ownerEmail: [expect.stringContaining("Não foi possível")] } } });
      expect(d.invites.inviteNew).not.toHaveBeenCalled();
      expect(d.invites.inviteExisting).not.toHaveBeenCalled();
    }
  });

  it("past the budget it answers RATE_LIMITED and records the event", async () => {
    const d = deps({ exhausted: true });
    expect(await inviteStore(d, coordinator, invite)).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 90 } });
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.partner_invite", schoolId: SCHOOL }));
    expect(d.invites.ownerLookup).not.toHaveBeenCalled();
  });

  it("invalid fields stop before any lookup", async () => {
    const d = deps();
    expect(await inviteStore(d, coordinator, { ...invite, ownerEmail: "ruim" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.invites.ownerLookup).not.toHaveBeenCalled();
  });
});

describe("parceria changes (US6.2)", () => {
  it("the side comes from the profile: a store cannot resume, a school cannot accept", async () => {
    const asStore = deps({ current: "paused" });
    expect(await changePartnershipAsPartner(asStore, owner, { partnershipId: SCHOOL, action: "resume" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    const asSchool = deps({ current: "pending" });
    expect(await changePartnershipAsSchool(asSchool, coordinator, { partnershipId: SCHOOL, action: "accept" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(asStore.partnerships.change).toHaveBeenCalledWith(expect.anything(), SCHOOL, "partner", expect.any(Function), null);
  });

  it("accepting and ending work for the right side; the office and a profile without a store are forbidden", async () => {
    expect(await changePartnershipAsPartner(deps({ current: "pending" }), owner, { partnershipId: SCHOOL, action: "accept" })).toEqual({ success: true, data: { status: "active" } });
    expect(await changePartnershipAsSchool(deps({ current: "active" }), coordinator, { partnershipId: SCHOOL, action: "end", reason: REASON })).toEqual({ success: true, data: { status: "ended" } });
    expect(await changePartnershipAsSchool(deps(), office, { partnershipId: SCHOOL, action: "end" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await changePartnershipAsPartner(deps(), nobody, { partnershipId: SCHOOL, action: "accept" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });

  it("a malformed id or action never reaches the store", async () => {
    const d = deps();
    expect(await changePartnershipAsSchool(d, coordinator, { partnershipId: "x", action: "end" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(await changePartnershipAsSchool(d, coordinator, { partnershipId: SCHOOL, action: "delete" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.partnerships.change).not.toHaveBeenCalled();
  });

  it("pausing and ending need a reason of 10 to 300 characters; nothing is written without one (D142)", async () => {
    const d = deps({ current: "active" });
    for (const reason of [undefined, "", "   curto  ", "x".repeat(301)]) {
      const raw = { partnershipId: SCHOOL, action: "pause", ...(reason === undefined ? {} : { reason }) };
      expect(await changePartnershipAsSchool(d, coordinator, raw)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { reason: [expect.any(String)] } } });
      expect(await changePartnershipAsPartner(d, owner, raw)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    }
    expect(await changePartnershipAsSchool(d, coordinator, { partnershipId: SCHOOL, action: "end" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.partnerships.change).not.toHaveBeenCalled();
  });

  it("the reason reaches the store as one trimmed line; resuming and accepting carry none", async () => {
    const d = deps({ current: "active" });
    expect(await changePartnershipAsPartner(d, owner, { partnershipId: SCHOOL, action: "pause", reason: `  Reforma da loja\n  até janeiro  ` })).toEqual({ success: true, data: { status: "paused" } });
    expect(d.partnerships.change).toHaveBeenLastCalledWith(expect.anything(), SCHOOL, "partner", expect.any(Function), "Reforma da loja até janeiro");
    const paused = deps({ current: "paused" });
    expect(await changePartnershipAsSchool(paused, coordinator, { partnershipId: SCHOOL, action: "resume", reason: "ignorado na retomada" })).toEqual({ success: true, data: { status: "active" } });
    expect(paused.partnerships.change).toHaveBeenLastCalledWith(expect.anything(), SCHOOL, "school", expect.any(Function), null);
  });
});

describe("store owner writes (US6.3 to US6.5)", () => {
  it("a profile without a store, or past the write budget, writes nothing", async () => {
    const d = deps();
    expect(await updatePartnerProfile(d, nobody, {})).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    const limited = deps({ exhausted: true });
    expect(await createStaff(limited, owner, { displayName: "Ana", locationId: "", pin: "4827" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(limited.staff.create).not.toHaveBeenCalled();
  });

  it("the PIN is digested with the store id before it reaches the store, and a weak one never does", async () => {
    const d = deps();
    expect(await createStaff(d, owner, { displayName: "Ana", locationId: "", pin: "4827" })).toEqual({ success: true, data: { staffId: STAFF_ID } });
    expect(d.staff.create).toHaveBeenCalledWith(owner, expect.objectContaining({ pinDigest: `${PARTNER}:4827`, pinSealed: `sealed:${PARTNER}:4827` }));
    expect(await createStaff(d, owner, { displayName: "Bia", locationId: "", pin: "1234" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { pin: [expect.any(String)] } } });
    expect(d.staff.create).toHaveBeenCalledTimes(1);
  });

  it("D169: only the store's owner sees a PIN; one without a sealed copy asks to be changed once", async () => {
    const d = deps();
    expect(await showStaffPin(d, nobody, { staffId: STAFF_ID })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.staff.revealPin).not.toHaveBeenCalled();
    expect(await showStaffPin(d, owner, { staffId: STAFF_ID })).toEqual({ success: true, data: { pin: "4827" } });
    d.staff.revealPin.mockResolvedValueOnce({ sealed: null });
    expect(await showStaffPin(d, owner, { staffId: STAFF_ID })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("Trocar PIN") } });
    d.staff.revealPin.mockResolvedValueOnce({ sealed: "sealed:other-store:4827" });
    expect(await showStaffPin(d, owner, { staffId: STAFF_ID })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    d.staff.revealPin.mockResolvedValueOnce("not_found");
    expect(await showStaffPin(d, owner, { staffId: STAFF_ID })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("reactivating over another active PIN explains how to fix it", async () => {
    const d = deps();
    d.staff.setStatus.mockResolvedValueOnce({ conflict: { pin: ["Outro atendente ativo já usa este PIN. Escolha outro."] } });
    expect(await setStaffStatus(d, owner, { staffId: STAFF_ID, status: "active" })).toMatchObject({ success: false, error: { code: "CONFLICT", message: expect.stringContaining("PIN novo") } });
  });

  it("an address needs valid hours; removing the primary one is explained", async () => {
    const d = deps();
    const form = { label: "Centro", address: "Av. Paulista", streetNumber: "100", complement: "", neighborhood: "Bela Vista", city: "São Paulo", state: "SP", postalCode: "", isPrimary: "", hours_mon_open: "18:00", hours_mon_close: "09:00" };
    expect(await saveLocation(d, owner, form)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { hours_mon_close: [expect.any(String)] } } });
    expect(d.locations.create).not.toHaveBeenCalled();
    expect(await saveLocation(d, owner, { ...form, hours_mon_close: "20:00" })).toEqual({ success: true, data: { locationId: "loc" } });
    d.locations.remove.mockResolvedValueOnce("primary" as never);
    expect(await removeLocation(d, owner, { locationId: SCHOOL })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("principal") } });
  });

  it("a logo must be an image: the server sniffs the bytes and never trusts the file name", async () => {
    const d = deps();
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    expect(await uploadPartnerLogo(d, owner, html)).toMatchObject({ success: false, error: { fields: { logo: [expect.stringContaining("Formato")] } } });
    expect(await uploadPartnerLogo(d, owner, new Uint8Array(0))).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(d.profile.setLogo).not.toHaveBeenCalled();
  });
});

describe("demo mode (D121)", () => {
  it("refuses a partner logo before the pipeline runs", async () => {
    const d = deps();
    d.demo = true;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(await uploadPartnerLogo(d, owner, png)).toMatchObject({ success: false, error: { message: "Na demonstração, o envio de fotos e logos está desligado." } });
    expect(d.images.logo).not.toHaveBeenCalled();
    expect(d.profile.setLogo).not.toHaveBeenCalled();
  });
});
