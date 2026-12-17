import { describe, expect, it, vi } from "vitest";
import { acceptRoleInvitation, declineRoleInvitation, resendRoleInvitation, revokeInvite } from "@/modules/tenancy/application/role-invitations";
import type { RoleInvitationDeps } from "@/modules/tenancy/application/role-invitation-ports";
import { ROLE_INVITATION_LABEL } from "@/modules/tenancy/domain/role-invitation";

const SUPER = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, isSuperAdmin: true };
const NOT_SUPER = { ...SUPER, isSuperAdmin: false };
const ME = { accountId: "22222222-2222-4222-8222-222222222222", requestIp: "10.0.0.1" };
const INV = "33333333-3333-4333-8333-333333333333";
const SCOPE = "44444444-4444-4444-8444-444444444444";

function deps(over: Partial<RoleInvitationDeps["store"]> = {}, allowed = true): RoleInvitationDeps {
  return {
    store: {
      accept: vi.fn(async () => ({ role: "school_admin" as const, scopeName: "Escola Alfa" })),
      decline: vi.fn(async () => "ok" as const),
      resend: vi.fn(async () => "queued" as const),
      revoke: vi.fn(async () => "ok" as const),
      ...over,
    },
    limiter: { hit: vi.fn(async () => (allowed ? { allowed: true, remaining: 1, retryAfterSeconds: 0 } : { allowed: false, remaining: 0, retryAfterSeconds: 30 })) } as unknown as RoleInvitationDeps["limiter"],
    events: { record: vi.fn(async () => undefined) } as unknown as RoleInvitationDeps["events"],
    outbox: { deliverSoon: vi.fn() },
  };
}

describe("acceptRoleInvitation", () => {
  it("returns the role and the scope name", async () => {
    expect(await acceptRoleInvitation(deps(), ME, { invitationId: INV })).toEqual({ success: true, data: { role: "school_admin", scopeName: "Escola Alfa" } });
  });

  it("an expired invitation asks for a new one; a missing or foreign one is the same 'not available'", async () => {
    expect(await acceptRoleInvitation(deps({ accept: vi.fn(async () => "expired" as const) }), ME, { invitationId: INV })).toMatchObject({
      success: false, error: { code: "PRECONDITION_FAILED", message: "Este convite venceu. Peça um novo a quem convidou você." },
    });
    expect(await acceptRoleInvitation(deps({ accept: vi.fn(async () => "not_found" as const) }), ME, { invitationId: INV })).toMatchObject({
      success: false, error: { code: "NOT_FOUND", message: "Este convite não está mais disponível." },
    });
  });

  it("is rate limited per account before touching the store, and rejects a bad id", async () => {
    const d = deps({}, false);
    expect(await acceptRoleInvitation(d, ME, { invitationId: INV })).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.store.accept).not.toHaveBeenCalled();
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.role_invitation", actorAccountId: ME.accountId }));
    expect((await acceptRoleInvitation(deps(), ME, { invitationId: "x" })).success).toBe(false);
  });
});

describe("declineRoleInvitation", () => {
  it("declines, answers not available for someone else's, and is rate limited", async () => {
    expect(await declineRoleInvitation(deps(), ME, { invitationId: INV })).toEqual({ success: true, data: { declined: true } });
    expect(await declineRoleInvitation(deps({ decline: vi.fn(async () => "not_found" as const) }), ME, { invitationId: INV })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    const d = deps({}, false);
    expect(await declineRoleInvitation(d, ME, { invitationId: INV })).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.store.decline).not.toHaveBeenCalled();
  });
});

describe("resendRoleInvitation and revokeInvite", () => {
  it("are super admin only", async () => {
    const d = deps();
    expect(await resendRoleInvitation(d, NOT_SUPER, { invitationId: INV })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await revokeInvite(d, NOT_SUPER, { scope: "school", scopeId: SCOPE, accountId: ME.accountId })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.store.resend).not.toHaveBeenCalled();
    expect(d.store.revoke).not.toHaveBeenCalled();
  });

  it("resend kicks the outbox; a closed invitation is refused", async () => {
    const d = deps();
    expect(await resendRoleInvitation(d, SUPER, { invitationId: INV })).toEqual({ success: true, data: { queued: true } });
    expect(d.outbox.deliverSoon).toHaveBeenCalled();
    expect(await resendRoleInvitation(deps({ resend: vi.fn(async () => "not_pending" as const) }), SUPER, { invitationId: INV })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });

  it("revoke validates the scope and refuses what is not pending", async () => {
    expect(await revokeInvite(deps(), SUPER, { scope: "school", scopeId: SCOPE, accountId: ME.accountId })).toEqual({ success: true, data: { revoked: true } });
    expect((await revokeInvite(deps(), SUPER, { scope: "planet", scopeId: SCOPE, accountId: ME.accountId })).success).toBe(false);
    expect(await revokeInvite(deps({ revoke: vi.fn(async () => "not_pending" as const) }), SUPER, { scope: "network", scopeId: SCOPE, accountId: ME.accountId })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });
});

describe("ROLE_INVITATION_LABEL", () => {
  it("follows the kind of the client for the school role", () => {
    expect(ROLE_INVITATION_LABEL("school_admin", "school")).toContain("Coordenar a escola");
    expect(ROLE_INVITATION_LABEL("school_admin", "company")).toContain("RH da empresa");
    expect(ROLE_INVITATION_LABEL("network_admin", null)).toContain("rede");
    expect(ROLE_INVITATION_LABEL("partner_owner", null)).toContain("loja");
  });
});
