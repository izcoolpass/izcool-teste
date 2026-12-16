import { describe, expect, it, vi } from "vitest";
import { ACTIVATION_MISMATCH, completeActivation, maskEmail, startActivation } from "@/modules/identity/application/activation";
import { confirmEmailLink } from "@/modules/identity/application/email-link";
import { acceptInvite } from "@/modules/identity/application/invite";
import { GENERIC_LOGIN_ERROR, LOGIN_FLOOR_MS, login } from "@/modules/identity/application/login";
import { changePassword, requestRecovery, resetPassword } from "@/modules/identity/application/passwords";
import { RATE_LIMITS } from "@/modules/security/application/limits";
import { ACCOUNT, claims, context, fakeDeps, REQUEST } from "./fakes";

const TODAY = "2026-09-28";
const nowSeconds = 1_800_000_000;
const freshLink = [{ method: "invite", timestamp: nowSeconds - 60 }];

describe("login (US2.1, V29)", () => {
  it("answers unknown CPF and wrong password with the same message, padded to the same floor", async () => {
    const unknown = fakeDeps();
    const r1 = await login(unknown.deps, { identifier: "529.982.247-25", password: "x", remember: true }, REQUEST);
    const wrong = fakeDeps({ store: { loginEmailForCpf: async () => "maria@escola.com" } });
    const r2 = await login(wrong.deps, { identifier: "529.982.247-25", password: "x", remember: true }, REQUEST);

    expect(r1).toEqual(r2);
    expect(r1.success ? null : r1.error.message).toBe(GENERIC_LOGIN_ERROR);
    expect(unknown.elapsed()).toBeGreaterThanOrEqual(LOGIN_FLOOR_MS);
    expect(wrong.elapsed()).toBeGreaterThanOrEqual(LOGIN_FLOOR_MS);
    expect(unknown.deps.session.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs in with the STORED address when a Gmail variant is typed (D114)", async () => {
    const { deps } = fakeDeps({ store: { accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "pedagogico.x@gmail.com" }) } });
    vi.mocked(deps.session.signInWithPassword).mockResolvedValueOnce("ok");
    const result = await login(deps, { identifier: "Pedagogicox@gmail.com", password: "x", remember: true }, REQUEST);
    expect(result.success).toBe(true);
    expect(deps.session.signInWithPassword).toHaveBeenCalledWith("pedagogico.x@gmail.com", "x", { sessionOnly: false });
    expect(vi.mocked(deps.limiter.hit).mock.calls[1]![0]).toEqual([{ rule: RATE_LIMITS.loginAccount, key: "pedagogicox@gmail.com" }]);
  });

  it("keeps the generic error and skips Auth when no account matches the e-mail", async () => {
    const { deps } = fakeDeps();
    const result = await login(deps, { identifier: "ninguem@gmail.com", password: "x", remember: true }, REQUEST);
    expect(result.success ? null : result.error.message).toBe(GENERIC_LOGIN_ERROR);
    expect(deps.session.signInWithPassword).not.toHaveBeenCalled();
  });

  it("stops before Auth when rate limited, and counts account + IP", async () => {
    const { deps } = fakeDeps({ limiter: { hit: async () => ({ allowed: false, retryAfterSeconds: 300 }) } });
    const result = await login(deps, { identifier: "maria@escola.com", password: "x", remember: false }, REQUEST);
    expect(result.success).toBe(false);
    expect(result.success ? null : result.error).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 300 });
    expect(deps.session.signInWithPassword).not.toHaveBeenCalled();
  });

  it("keys the strict bucket on account + IP and resolves a CPF to the account's email (M4, AUTH-9)", async () => {
    const { deps } = fakeDeps({ store: { loginEmailForCpf: async () => "maria@escola.com" } });
    await login(deps, { identifier: "529.982.247-25", password: "x", remember: true }, REQUEST);
    await login(deps, { identifier: "Maria@Escola.com", password: "x", remember: true }, REQUEST);
    const hit = vi.mocked(deps.limiter.hit);
    for (const checks of [hit.mock.calls[0]![0], hit.mock.calls[2]![0]]) {
      expect(checks).toEqual([
        { rule: RATE_LIMITS.loginAccountIp, key: `maria@escola.com|${REQUEST.ip}` },
        { rule: RATE_LIMITS.loginIp, key: REQUEST.ip },
      ]);
    }
    expect(hit.mock.calls[1]![0]).toEqual([{ rule: RATE_LIMITS.loginAccount, key: "maria@escola.com" }]);
  });

  it("does not touch the account ceiling once the (account, IP) bucket refuses", async () => {
    const { deps } = fakeDeps({ limiter: { hit: vi.fn(async () => ({ allowed: false, retryAfterSeconds: 120 })) } });
    const r = await login(deps, { identifier: "maria@escola.com", password: "x", remember: true }, REQUEST);
    expect(r.success ? null : r.error.code).toBe("RATE_LIMITED");
    expect(deps.limiter.hit).toHaveBeenCalledTimes(1);
  });

  it("falls back to a per-account strict key without a trusted IP", async () => {
    const { deps } = fakeDeps();
    await login(deps, { identifier: "maria@escola.com", password: "x", remember: true }, { ip: null, userAgent: null });
    expect(vi.mocked(deps.limiter.hit).mock.calls[0]![0]).toEqual([{ rule: RATE_LIMITS.loginAccountIp, key: "maria@escola.com|sem-ip" }]);
  });

  it("follows `next` only when it is an internal path", async () => {
    const { deps } = fakeDeps({ store: { accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) }, session: { signInWithPassword: async () => "ok" } });
    const good = await login(deps, { identifier: "maria@escola.com", password: "x", remember: true, next: "/instituicao/membros" }, REQUEST);
    const evil = await login(deps, { identifier: "maria@escola.com", password: "x", remember: true, next: "//evil.com" }, REQUEST);
    expect(good).toEqual({ success: true, data: { redirectTo: "/instituicao/membros" } });
    expect(evil).toEqual({ success: true, data: { redirectTo: "/escolher-perfil" } });
  });

  it("passes 'Lembrar acesso' off as a session-only login", async () => {
    const { deps } = fakeDeps({ store: { accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) }, session: { signInWithPassword: vi.fn(async () => "ok" as const) } });
    await login(deps, { identifier: "maria@escola.com", password: "x", remember: false }, REQUEST);
    expect(deps.session.signInWithPassword).toHaveBeenCalledWith("maria@escola.com", "x", { sessionOnly: true });
  });
});

describe("recovery (US2.4)", () => {
  it("returns the same success for unknown, suspended and active accounts; only active/invited get mail", async () => {
    const none = fakeDeps();
    const suspended = fakeDeps({ store: { accountByEmail: async () => ({ id: ACCOUNT, status: "suspended", email: "maria@escola.com" }) } });
    const active = fakeDeps({ store: { accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) } });
    const results = await Promise.all([none, suspended, active].map((f) => requestRecovery(f.deps, { identifier: "maria@escola.com" }, REQUEST)));
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(none.deps.mailer.sendRecovery).not.toHaveBeenCalled();
    expect(suspended.deps.mailer.sendRecovery).not.toHaveBeenCalled();
    expect(active.deps.mailer.sendRecovery).toHaveBeenCalledWith("maria@escola.com");
  });

  it("shares one budget between email and CPF, and sends the email after the response (AUTH-5)", async () => {
    const { deps } = fakeDeps({ store: { loginEmailForCpf: async () => "maria@escola.com", accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) } });
    await requestRecovery(deps, { identifier: "529.982.247-25" }, REQUEST);
    await requestRecovery(deps, { identifier: "maria@escola.com" }, REQUEST);
    const calls = vi.mocked(deps.limiter.hit).mock.calls.map((c) => c[0]);
    expect(calls[0]).toEqual([{ rule: RATE_LIMITS.recoveryAccount, key: "maria@escola.com" }, { rule: RATE_LIMITS.recoveryIp, key: REQUEST.ip }]);
    expect(calls[1]).toEqual([{ rule: RATE_LIMITS.recoveryGlobal, key: "all" }]);
    expect(calls[2]).toEqual(calls[0]);
    expect(deps.defer).toHaveBeenCalledTimes(2);
    expect(deps.mailer.sendRecovery).toHaveBeenCalledWith("maria@escola.com");
  });

  it("past the global ceiling sends nothing but answers the same (M7)", async () => {
    let call = 0;
    const capped = fakeDeps({
      store: { accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) },
      limiter: { hit: async () => ({ allowed: call++ === 0, retryAfterSeconds: 0 }) },
    });
    const none = fakeDeps();
    const a = await requestRecovery(capped.deps, { identifier: "maria@escola.com" }, REQUEST);
    const b = await requestRecovery(none.deps, { identifier: "maria@escola.com" }, REQUEST);
    expect(a).toEqual(b);
    expect(capped.deps.mailer.sendRecovery).not.toHaveBeenCalled();
    expect(capped.deps.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.recovery_global" }));
    expect(none.deps.limiter.hit).toHaveBeenCalledTimes(1);
  });

  it("refuses a reset over a revoked session, a suspended or a still-invited account (AUTH-7)", async () => {
    const fresh = async () => claims([{ method: "recovery", timestamp: nowSeconds - 60 }]);
    const input = { password: "carteirinha2026", passwordConfirm: "carteirinha2026" };
    const revoked = fakeDeps({ session: { claims: fresh }, store: { sessionContext: async () => ({ ...context("active"), sessionLive: false }) } });
    const suspended = fakeDeps({ session: { claims: fresh }, store: { sessionContext: async () => context("suspended") } });
    const invited = fakeDeps({ session: { claims: fresh }, store: { sessionContext: async () => context("invited") } });
    const codes: Array<string | null> = [];
    for (const f of [revoked, suspended, invited]) {
      const r = await resetPassword(f.deps, input, REQUEST);
      expect(f.deps.session.updatePassword).not.toHaveBeenCalled();
      codes.push(r.success ? null : r.error.code);
    }
    expect(codes).toEqual(["UNAUTHENTICATED", "FORBIDDEN", "PRECONDITION_FAILED"]);
  });

  it("resets only from a fresh link session and signs out the other sessions", async () => {
    const stale = fakeDeps({ session: { claims: async () => claims([{ method: "recovery", timestamp: nowSeconds - 3600 }]) }, store: { sessionContext: async () => context("active") } });
    const staleResult = await resetPassword(stale.deps, { password: "carteirinha2026", passwordConfirm: "carteirinha2026" }, REQUEST);
    expect(staleResult.success ? null : staleResult.error.code).toBe("PRECONDITION_FAILED");
    expect(stale.deps.session.updatePassword).not.toHaveBeenCalled();

    const fresh = fakeDeps({ session: { claims: async () => claims([{ method: "recovery", timestamp: nowSeconds - 60 }]) }, store: { sessionContext: async () => context("active") } });
    const ok = await resetPassword(fresh.deps, { password: "carteirinha2026", passwordConfirm: "carteirinha2026" }, REQUEST);
    expect(ok.success).toBe(true);
    expect(fresh.deps.session.signOut).toHaveBeenCalledWith("others");
    expect(fresh.deps.store.recordPasswordChange).toHaveBeenCalledWith(ACCOUNT, "reset", REQUEST.ip);
  });

  it("changes the password in-profile only with the right current password (US2.5)", async () => {
    const wrong = fakeDeps({ mailer: { changePasswordWithCurrent: async () => "wrong_current" } });
    const r = await changePassword(wrong.deps, { currentPassword: "velha12345", password: "carteirinha2026", passwordConfirm: "carteirinha2026" }, { accountId: ACCOUNT, email: "m@e.com" }, REQUEST);
    expect(r.success ? null : r.error.fields).toEqual({ currentPassword: ["Senha atual incorreta."] });
    expect(wrong.deps.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "auth.password_change_failed" }));
    expect(wrong.deps.session.signOut).not.toHaveBeenCalled();
  });
});

describe("invite acceptance (US2.2, V03)", () => {
  const input = { password: "carteirinha2026", passwordConfirm: "carteirinha2026", acceptTerms: true };

  it("refuses an already active account even with a fresh link", async () => {
    const { deps } = fakeDeps({ session: { claims: async () => claims(freshLink) }, store: { sessionContext: async () => context("active") } });
    const r = await acceptInvite(deps, input, REQUEST);
    expect(r.success ? null : r.error.code).toBe("PRECONDITION_FAILED");
    expect(deps.session.updatePassword).not.toHaveBeenCalled();
  });

  it("refuses an invited account whose link login is stale, and requires the terms", async () => {
    const stale = fakeDeps({ session: { claims: async () => claims([{ method: "invite", timestamp: nowSeconds - 7200 }]) }, store: { sessionContext: async () => context("invited") } });
    expect((await acceptInvite(stale.deps, input, REQUEST)).success).toBe(false);

    const noTerms = fakeDeps({ session: { claims: async () => claims(freshLink) }, store: { sessionContext: async () => context("invited") } });
    const r = await acceptInvite(noTerms.deps, { ...input, acceptTerms: false }, REQUEST);
    expect(r.success ? null : r.error.fields?.acceptTerms).toBeDefined();
  });

  it("refuses a revoked session even while the account is invited (AUTH-7)", async () => {
    const { deps } = fakeDeps({ session: { claims: async () => claims(freshLink) }, store: { sessionContext: async () => ({ ...context("invited"), sessionLive: false }) } });
    const r = await acceptInvite(deps, input, REQUEST);
    expect(r.success ? null : r.error.code).toBe("UNAUTHENTICATED");
    expect(deps.session.updatePassword).not.toHaveBeenCalled();
  });

  it("activates, records consents and signs out other sessions", async () => {
    const { deps } = fakeDeps({ session: { claims: async () => claims(freshLink) }, store: { sessionContext: async () => context("invited") } });
    const r = await acceptInvite(deps, input, REQUEST);
    expect(r).toEqual({ success: true, data: { redirectTo: "/escolher-perfil" } });
    expect(deps.store.acceptInvite).toHaveBeenCalledWith({ accountId: ACCOUNT, email: "maria@escola.com", ip: REQUEST.ip, userAgent: REQUEST.userAgent });
    expect(deps.session.signOut).toHaveBeenCalledWith("others");
  });
});

describe("activation by printed code (US2.3, V08)", () => {
  const input = { code: "ABCD-EFGH", cpf: "529.982.247-25", birthDate: "05/05/2005", email: "Novo@Mail.com" };
  const match = { memberId: "m1", schoolId: "s1", fullName: "Aluno Teste", codeDigest: "activation_code:ABCD2345" };

  it("gives one generic error for any mismatch, padded", async () => {
    const f = fakeDeps();
    const r = await startActivation(f.deps, input, REQUEST, TODAY);
    expect(r.success ? null : r.error.message).toBe(ACTIVATION_MISMATCH);
    expect(f.elapsed()).toBeGreaterThanOrEqual(900);
  });

  it("never binds on the spot: new emails get an invite and a pending claim", async () => {
    const { deps } = fakeDeps({ store: { matchActivation: async () => match } });
    const r = await startActivation(deps, input, REQUEST, TODAY);
    expect(r).toEqual({ success: true, data: { maskedEmail: maskEmail("novo@mail.com") } });
    expect(deps.directory.invite).toHaveBeenCalledWith("novo@mail.com", "Aluno Teste");
    expect(deps.store.createActivationClaim).toHaveBeenCalledWith(expect.objectContaining({ accountId: ACCOUNT, newAccount: true, match }));
    expect(deps.store.completeActivation).not.toHaveBeenCalled();
  });

  it("existing accounts get a login link; suspended ones get nothing but the same answer", async () => {
    const existing = fakeDeps({ store: { matchActivation: async () => match, accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "novo@mail.com" }) } });
    const suspended = fakeDeps({ store: { matchActivation: async () => match, accountByEmail: async () => ({ id: ACCOUNT, status: "suspended", email: "maria@escola.com" }) } });
    const a = await startActivation(existing.deps, input, REQUEST, TODAY);
    const b = await startActivation(suspended.deps, input, REQUEST, TODAY);
    expect(a).toEqual(b);
    expect(existing.deps.mailer.sendLoginLink).toHaveBeenCalledWith("novo@mail.com");
    expect(suspended.deps.mailer.sendLoginLink).not.toHaveBeenCalled();
    expect(suspended.deps.store.createActivationClaim).not.toHaveBeenCalled();
  });

  it("validates the three factors' formats before touching the database", async () => {
    const { deps } = fakeDeps();
    const r = await startActivation(deps, { ...input, code: "0O1I", cpf: "123", birthDate: "31/02/2005" }, REQUEST, TODAY);
    expect(r.success ? null : Object.keys(r.error.fields ?? {}).sort()).toEqual(["birthDate", "code", "cpf"]);
    expect(deps.limiter.hit).not.toHaveBeenCalled();
  });

  it("completes only from a fresh link session", async () => {
    const stale = fakeDeps({ session: { claims: async () => claims([{ method: "magiclink", timestamp: nowSeconds - 7200 }]) }, store: { sessionContext: async () => context("active") } });
    const r = await completeActivation(stale.deps, REQUEST);
    expect(r.success ? null : r.error.code).toBe("PRECONDITION_FAILED");
    expect(stale.deps.store.completeActivation).not.toHaveBeenCalled();
  });

  it("completes only over a live session of an active account (AUTH-7)", async () => {
    const link = async () => claims([{ method: "magiclink", timestamp: nowSeconds - 60 }]);
    const revoked = fakeDeps({ session: { claims: link }, store: { sessionContext: async () => ({ ...context("active"), sessionLive: false }) } });
    const invited = fakeDeps({ session: { claims: link }, store: { sessionContext: async () => context("invited") } });
    const live = fakeDeps({ session: { claims: link }, store: { sessionContext: async () => context("active") } });
    expect((await completeActivation(revoked.deps, REQUEST)).success).toBe(false);
    expect((await completeActivation(invited.deps, REQUEST)).success).toBe(false);
    expect(revoked.deps.store.completeActivation).not.toHaveBeenCalled();
    expect(invited.deps.store.completeActivation).not.toHaveBeenCalled();
    expect(await completeActivation(live.deps, REQUEST)).toEqual({ success: true, data: { redirectTo: "/escolher-perfil" } });
  });

  it("keeps a live claim for another card: no link, same answer (AUTHZ-9)", async () => {
    const kept = fakeDeps({ store: { matchActivation: async () => match, accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }), createActivationClaim: async () => "kept_other" as const } });
    const saved = fakeDeps({ store: { matchActivation: async () => match, accountByEmail: async () => ({ id: ACCOUNT, status: "active", email: "maria@escola.com" }) } });
    expect(await startActivation(kept.deps, input, REQUEST, TODAY)).toEqual(await startActivation(saved.deps, input, REQUEST, TODAY));
    expect(kept.deps.mailer.sendLoginLink).not.toHaveBeenCalled();
    expect(kept.deps.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "auth.activation_claim_kept" }));
  });
});

describe("email links (V30)", () => {
  it("allowlists link types and maps each to a fixed destination", async () => {
    const { deps } = fakeDeps();
    expect(await confirmEmailLink(deps, { tokenHash: "a".repeat(56), type: "recovery" }, REQUEST)).toEqual({ success: true, data: { redirectTo: "/redefinir-senha" } });
    expect((await confirmEmailLink(deps, { tokenHash: "a".repeat(56), type: "email_change" }, REQUEST)).success).toBe(true);
    expect((await confirmEmailLink(deps, { tokenHash: "a".repeat(56), type: "signup" }, REQUEST)).success).toBe(false);
    expect((await confirmEmailLink(deps, { tokenHash: "../../x", type: "invite" }, REQUEST)).success).toBe(false);
  });
});
