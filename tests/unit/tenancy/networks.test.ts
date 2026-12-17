import { describe, expect, it, vi } from "vitest";
import type { NetworkDeps } from "@/modules/tenancy/application/network-ports";
import { addManager, addNetworkAdmin, correctNetworkAdminEmail, createNetwork, removeNetworkAdmin, renameNetwork, resendNetworkAdminInvite } from "@/modules/tenancy/application/networks";
import { createNetworkInput, removeNetworkAdminInput } from "@/modules/tenancy/domain/network";

const SUPER = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, isSuperAdmin: true };
const NOT_SUPER = { ...SUPER, isSuperAdmin: false };
const NETWORK = "22222222-2222-4222-8222-222222222222";
const ACCOUNT = "33333333-3333-4333-8333-333333333333";

const valid = { name: "Rede Pioneiros", slug: "rede-pioneiros", adminName: "Marta Lima", adminEmail: " Marta@Rede.com.br " };

function deps(overrides: Partial<NetworkDeps["store"]> = {}, ensureUser: string | null = ACCOUNT, demo = false): NetworkDeps {
  return {
    store: {
      accountByEmail: vi.fn(async () => null),
      createNetwork: vi.fn(async () => ({ networkId: NETWORK })),
      addAdmin: vi.fn(async () => "ok" as const),
      addManager: vi.fn(async () => "ok" as const),
      removeAdmin: vi.fn(async () => "ok" as const),
      renameNetwork: vi.fn(async () => "ok" as const),
      requeueInvite: vi.fn(async () => "queued" as const),
      invitedAdmin: vi.fn(async () => ({ email: "marta@rede.com.br" })),
      replaceAdminEmail: vi.fn(async () => "ok" as const),
      ...overrides,
    },
    authUsers: { ensureUser: vi.fn(async () => ensureUser), changeEmail: vi.fn(async () => "ok" as const) },
    outbox: { deliverSoon: vi.fn() },
    demo,
  };
}

describe("network inputs", () => {
  it("normalizes the e-mail and rejects a bad slug or a short reason", () => {
    expect(createNetworkInput.parse(valid)).toMatchObject({ adminEmail: "marta@rede.com.br", slug: "rede-pioneiros" });
    expect(createNetworkInput.safeParse({ ...valid, slug: "Com Espaço" }).success).toBe(false);
    expect(removeNetworkAdminInput.safeParse({ networkId: NETWORK, accountId: ACCOUNT, reason: "curto" }).success).toBe(false);
  });
});

describe("createNetwork", () => {
  it("is super-admin only", async () => {
    const d = deps();
    const result = await createNetwork(d, NOT_SUPER, valid);
    expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.store.createNetwork).not.toHaveBeenCalled();
  });

  it("creates a new admin with an invite and kicks the outbox", async () => {
    const d = deps();
    expect(await createNetwork(d, SUPER, valid)).toEqual({ success: true, data: { networkId: NETWORK } });
    expect(d.authUsers.ensureUser).toHaveBeenCalledWith("marta@rede.com.br", "Marta Lima");
    expect(d.store.createNetwork).toHaveBeenCalledWith(expect.objectContaining({ slug: "rede-pioneiros" }), { accountId: ACCOUNT, isNew: true, needsInvite: true }, SUPER);
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
  });

  it("an existing active account gets the role without an invite", async () => {
    const d = deps({ accountByEmail: vi.fn(async () => ({ id: ACCOUNT, status: "active" as const })) });
    await createNetwork(d, SUPER, valid);
    expect(d.authUsers.ensureUser).not.toHaveBeenCalled();
    expect(d.store.createNetwork).toHaveBeenCalledWith(expect.anything(), { accountId: ACCOUNT, isNew: false, needsInvite: false }, SUPER);
  });

  it("refuses a suspended account", async () => {
    const d = deps({ accountByEmail: vi.fn(async () => ({ id: ACCOUNT, status: "suspended" as const })) });
    const result = await createNetwork(d, SUPER, valid);
    expect(result).toMatchObject({ success: false, error: { fields: { adminEmail: expect.any(Array) } } });
    expect(d.store.createNetwork).not.toHaveBeenCalled();
  });

  it("demo mode only takes demo e-mails (D121)", async () => {
    const d = deps({}, ACCOUNT, true);
    const result = await createNetwork(d, SUPER, valid);
    expect(result).toMatchObject({ success: false, error: { fields: { adminEmail: expect.any(Array) } } });
    expect(d.authUsers.ensureUser).not.toHaveBeenCalled();
  });

  it("a taken slug comes back as a field error", async () => {
    const d = deps({ createNetwork: vi.fn(async () => ({ conflicts: { slug: ["em uso"] } })) });
    expect(await createNetwork(d, SUPER, valid)).toMatchObject({ success: false, error: { code: "CONFLICT", fields: { slug: ["em uso"] } } });
    expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
  });
});

describe("addNetworkAdmin", () => {
  const raw = { networkId: NETWORK, adminName: "Paulo Dias", adminEmail: "paulo@rede.com.br" };

  it("is super-admin only and adds a new admin with an invite", async () => {
    expect(await addNetworkAdmin(deps(), NOT_SUPER, raw)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    const d = deps();
    expect(await addNetworkAdmin(d, SUPER, raw)).toEqual({ success: true, data: { added: true } });
    expect(d.store.addAdmin).toHaveBeenCalledWith(NETWORK, { adminName: "Paulo Dias", adminEmail: "paulo@rede.com.br" }, { accountId: ACCOUNT, isNew: true, needsInvite: true }, SUPER);
  });

  // D175: an active account now gets a role invitation by e-mail (no role until it accepts), so the outbox is kicked.
  it("an active account is passed on as such (the store invites it) and the outbox is kicked for the invitation mail", async () => {
    const d = deps({ accountByEmail: vi.fn(async () => ({ id: ACCOUNT, status: "active" as const })) });
    await addNetworkAdmin(d, SUPER, raw);
    expect(d.store.addAdmin).toHaveBeenCalledWith(NETWORK, expect.anything(), { accountId: ACCOUNT, isNew: false, needsInvite: false }, SUPER);
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
  });

  it("a pending invitation already waiting is a field error and sends nothing", async () => {
    const d = deps({ addAdmin: vi.fn(async () => "already_invited" as const) });
    expect(await addNetworkAdmin(d, SUPER, raw)).toMatchObject({ success: false, error: { fields: { adminEmail: [expect.stringContaining("convite esperando")] } } });
    expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
    const m = deps({ addManager: vi.fn(async () => "already_invited" as const) });
    expect(await addManager(m, SUPER, { scope: "partner", scopeId: NETWORK, adminName: "Paulo Dias", adminEmail: "paulo@loja.com.br" })).toMatchObject({ success: false, error: { fields: { adminEmail: [expect.stringContaining("convite esperando")] } } });
  });

  it("refuses someone who already administers the network and an unknown network", async () => {
    expect(await addNetworkAdmin(deps({ addAdmin: vi.fn(async () => "already_admin" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { fields: { adminEmail: expect.any(Array) } } });
    expect(await addNetworkAdmin(deps({ addAdmin: vi.fn(async () => "not_found" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });
});

describe("addManager (D165)", () => {
  const raw = { scope: "partner", scopeId: NETWORK, adminName: "Paulo Dias", adminEmail: " Paulo@Loja.com.br " };

  it("is super-admin only, and only for an institution or a store", async () => {
    expect(await addManager(deps(), NOT_SUPER, raw)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await addManager(deps(), SUPER, { ...raw, scope: "network" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("invites a new person, refuses a suspended account and somebody who already has the access", async () => {
    const d = deps();
    expect(await addManager(d, SUPER, raw)).toEqual({ success: true, data: { added: true } });
    expect(d.store.addManager).toHaveBeenCalledWith("partner", NETWORK, { name: "Paulo Dias", email: "paulo@loja.com.br" }, { accountId: ACCOUNT, isNew: true, needsInvite: true }, SUPER);
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
    const suspended = deps({ accountByEmail: vi.fn(async () => ({ id: ACCOUNT, status: "suspended" as const })) });
    expect((await addManager(suspended, SUPER, raw)).success).toBe(false);
    expect(suspended.store.addManager).not.toHaveBeenCalled();
    expect(await addManager(deps({ addManager: vi.fn(async () => "already_admin" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { fields: { adminEmail: expect.any(Array) } } });
  });
});

describe("removeNetworkAdmin, renameNetwork, resend", () => {
  const remove = { networkId: NETWORK, accountId: ACCOUNT, reason: "Saiu da rede em novembro" };

  it("refuses the last admin and someone who is not an admin of that network", async () => {
    expect(await removeNetworkAdmin(deps({ removeAdmin: vi.fn(async () => "last_admin" as const) }), SUPER, remove)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await removeNetworkAdmin(deps({ removeAdmin: vi.fn(async () => "not_admin" as const) }), SUPER, remove)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await removeNetworkAdmin(deps(), NOT_SUPER, remove)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await removeNetworkAdmin(deps(), SUPER, { ...remove, reason: "curto" })).toMatchObject({ success: false, error: { fields: { reason: expect.any(Array) } } });
    expect(await removeNetworkAdmin(deps(), SUPER, remove)).toEqual({ success: true, data: { removed: true } });
  });

  it("renames with a reason and refuses the same name", async () => {
    const raw = { networkId: NETWORK, name: "Rede Nova", reason: "Mudança de marca da rede" };
    expect(await renameNetwork(deps(), SUPER, raw)).toEqual({ success: true, data: { renamed: true } });
    expect(await renameNetwork(deps({ renameNetwork: vi.fn(async () => "unchanged" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await renameNetwork(deps(), SUPER, { ...raw, reason: "" })).toMatchObject({ success: false });
  });

  it("resends only while invited", async () => {
    const raw = { networkId: NETWORK, accountId: ACCOUNT };
    const d = deps();
    expect(await resendNetworkAdminInvite(d, SUPER, raw)).toEqual({ success: true, data: { queued: true } });
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
    expect(await resendNetworkAdminInvite(deps({ requeueInvite: vi.fn(async () => "not_invited" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });
});

describe("correctNetworkAdminEmail", () => {
  const raw = { networkId: NETWORK, accountId: ACCOUNT, email: "novo@rede.com.br" };

  it("moves Auth and the app together and queues the invite", async () => {
    const d = deps();
    expect(await correctNetworkAdminEmail(d, SUPER, raw)).toEqual({ success: true, data: { queued: true } });
    expect(d.authUsers.changeEmail).toHaveBeenCalledWith(ACCOUNT, "novo@rede.com.br");
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
  });

  it("refuses when not invited, shared with other access, or the same inbox", async () => {
    expect(await correctNetworkAdminEmail(deps({ invitedAdmin: vi.fn(async () => "not_invited" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await correctNetworkAdminEmail(deps({ invitedAdmin: vi.fn(async () => "shared" as const) }), SUPER, raw)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await correctNetworkAdminEmail(deps({ invitedAdmin: vi.fn(async () => ({ email: "n.o.v.o+x@gmail.com" })) }), SUPER, { ...raw, email: "novo@gmail.com" })).toMatchObject({ success: false, error: { fields: { email: expect.any(Array) } } });
  });

  it("puts Auth back when the app refuses", async () => {
    const d = deps({ replaceAdminEmail: vi.fn(async () => "not_invited" as const) });
    expect(await correctNetworkAdminEmail(d, SUPER, raw)).toMatchObject({ success: false });
    expect(d.authUsers.changeEmail).toHaveBeenLastCalledWith(ACCOUNT, "marta@rede.com.br");
  });

  it("is super-admin only", async () => {
    expect(await correctNetworkAdminEmail(deps(), NOT_SUPER, raw)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});
