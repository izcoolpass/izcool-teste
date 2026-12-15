import { describe, expect, it, vi } from "vitest";
import { decideDependent, inviteDependentAccess, reactivateDependent, removeDependentAsStaff, removeOwnDependent, requestDependent } from "@/modules/dependents/application/dependents";
import { setDependentsEnabled } from "@/modules/dependents/application/enable";
import type { ApproveOutcome, DependentDeps, HolderActor, InviteOutcome, PendingContact, ReactivateOutcome, RequestOutcome, StaffActor } from "@/modules/dependents/application/ports";
import type { RateCheck } from "@/modules/security";
import { buildNotice } from "@/shared/infrastructure/email/notice-email";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const HOLDER = "33333333-3333-4333-8333-333333333333";
const MEMBER = "66666666-6666-4666-8666-666666666666";
const ME = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: "1.2.3.4" };
const HOLDER_ACTOR: HolderActor = { ...ME, memberId: HOLDER, schoolId: SCHOOL, clientKind: "school" };
const STAFF: StaffActor = { ...ME, schoolId: SCHOOL, clientKind: "school" };
const FORM = { fullName: "Ana Souza", cpf: "529.982.247-25", birthDate: "10/03/2014", relationship: "filho" };

function setup(over: { enabled?: boolean; request?: RequestOutcome; approve?: ApproveOutcome; limited?: boolean; probeLimited?: boolean; account?: Awaited<ReturnType<DependentDeps["accounts"]["byEmail"]>> } = {}) {
  const store = {
    schoolContext: vi.fn(async () => ({ today: "2026-11-29", enabled: over.enabled ?? true })),
    request: vi.fn(async () => over.request ?? ({ kind: "created", memberId: MEMBER, adult: false } as RequestOutcome)),
    contact: vi.fn(async () => ({ fullName: "Bia Souza", email: "bia@exemplo.com", adult: true, refusal: null }) as PendingContact | null),
    inviteContact: vi.fn(async () => ({ fullName: "Bia Souza", refusal: null }) as { fullName: string; refusal: Exclude<InviteOutcome, "ok"> | null } | null),
    invite: vi.fn(async () => "ok" as InviteOutcome),
    reactivate: vi.fn(async () => "ok" as ReactivateOutcome),
    approve: vi.fn(async () => over.approve ?? ("ok" as ApproveOutcome)),
    reject: vi.fn(async () => "ok" as "ok" | "not_found" | "already_decided" | "own_household"),
    remove: vi.fn(async () => "ok" as "ok" | "not_found" | "own_household"),
  };
  const accounts = { byEmail: vi.fn(async () => over.account ?? null), ensureUser: vi.fn(async () => "99999999-9999-4999-8999-999999999999" as string | null) };
  const hit = vi.fn(async (checks: readonly RateCheck[], _options?: { failClosed?: boolean }) => {
    const probe = checks[0]!.rule.bucket.startsWith("cpf_probe");
    return { allowed: probe ? !over.probeLimited : !over.limited, retryAfterSeconds: 600 };
  });
  const deps: DependentDeps = {
    store, accounts, cpf: { digest: (c) => `d:${c}`, seal: (c) => `s:${c}` }, limiter: { hit }, events: { record: vi.fn(async () => undefined) },
    outbox: { deliverSoon: vi.fn() }, demo: false,
  };
  return { deps, store, accounts, hit };
}

describe("requestDependent", () => {
  it("creates the request with the digest and the sealed CPF, then kicks the outbox", async () => {
    const { deps, store } = setup();
    const r = await requestDependent(deps, HOLDER_ACTOR, FORM);
    expect(r).toEqual({ success: true, data: { memberId: MEMBER, adult: false } });
    expect(store.request).toHaveBeenCalledWith(expect.objectContaining({ memberId: HOLDER, schoolId: SCHOOL }), expect.objectContaining({ fullName: "Ana Souza", adult: false }), { digest: "d:52998224725", sealed: "s:52998224725" });
    expect(deps.outbox.deliverSoon).toHaveBeenCalledOnce();
  });

  it("only the holder's own card asks: a guardian, a dependent or a staff profile has no card", async () => {
    const { deps, store, hit } = setup();
    const r = await requestDependent(deps, { ...HOLDER_ACTOR, memberId: null, schoolId: null }, FORM);
    expect(r).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(hit).not.toHaveBeenCalled();
    expect(store.request).not.toHaveBeenCalled();
  });

  it("a school without dependents on refuses with the words of its kind, before touching the form", async () => {
    const { deps, store } = setup({ enabled: false });
    const school = await requestDependent(deps, HOLDER_ACTOR, FORM);
    expect(school).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: "Esta escola ainda não oferece dependentes." } });
    const company = await requestDependent(deps, { ...HOLDER_ACTOR, clientKind: "company" }, FORM);
    expect(company).toMatchObject({ success: false, error: { message: "Esta empresa ainda não oferece dependentes." } });
    expect(store.request).not.toHaveBeenCalled();
  });

  it("a malformed form is a field error and never reaches the store", async () => {
    const { deps, store } = setup();
    const r = await requestDependent(deps, HOLDER_ACTOR, { ...FORM, cpf: "123" });
    expect(r).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { cpf: expect.any(Array) } } });
    expect(store.request).not.toHaveBeenCalled();
  });

  it("an adult without an e-mail is a field error", async () => {
    const { deps } = setup();
    const r = await requestDependent(deps, HOLDER_ACTOR, { ...FORM, birthDate: "10/03/2000" });
    expect(r).toMatchObject({ success: false, error: { fields: { email: expect.any(Array) } } });
  });

  it("paid slots say 'em breve'; a locked slot names the date", async () => {
    const paid = await requestDependent(setup({ request: { kind: "paid_only" } }).deps, HOLDER_ACTOR, FORM);
    expect(paid).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("em breve") } });
    const locked = await requestDependent(setup({ request: { kind: "slot_locked", until: "2027-05-29T10:00:00Z" } }).deps, HOLDER_ACTOR, FORM);
    expect(locked).toMatchObject({ success: false, error: { message: expect.stringContaining("29/05/2027") } });
  });

  it("a taken CPF spends the probe budget (fails closed) and, past it, withholds the answer", async () => {
    const taken = setup({ request: { kind: "cpf_holder" } });
    const r = await requestDependent(taken.deps, HOLDER_ACTOR, FORM);
    expect(r).toMatchObject({ success: false, error: { code: "CONFLICT", fields: { cpf: expect.any(Array) } } });
    const probe = taken.hit.mock.calls.find(([checks]) => checks[0]!.rule.bucket.startsWith("cpf_probe"));
    expect(probe?.[1]?.failClosed).toBe(true);
    expect(r).toMatchObject({ error: { message: expect.stringMatching(/^Este CPF já tem carteirinha própria nesta escola\. Confira o número\. Se estiver certo, fale com a coordenação\.$/) } });
    const company = await requestDependent(setup({ request: { kind: "cpf_dependent" } }).deps, { ...HOLDER_ACTOR, clientKind: "company" }, FORM);
    expect(company).toMatchObject({ error: { message: expect.stringMatching(/já é dependente nesta empresa\. Confira o número\. Se estiver certo, fale com o RH\.$/) } });
    const spent = await requestDependent(setup({ request: { kind: "cpf_dependent" }, probeLimited: true }).deps, HOLDER_ACTOR, FORM);
    expect(spent).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
  });

  it("the request budget is per account and per school", async () => {
    const { deps, store, hit } = setup({ limited: true });
    const r = await requestDependent(deps, HOLDER_ACTOR, FORM);
    expect(r).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(hit.mock.calls[0]![0].map((c) => c.key)).toEqual([ME.accountId, SCHOOL]);
    expect(store.request).not.toHaveBeenCalled();
  });
});

describe("decideDependent", () => {
  it("a minor is approved without any account work", async () => {
    const { deps, store, accounts } = setup();
    store.contact.mockResolvedValueOnce({ fullName: "Ana Souza", email: null, adult: false, refusal: null });
    expect(await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toEqual({ success: true, data: { decision: "approve" } });
    expect(accounts.byEmail).not.toHaveBeenCalled();
    expect(store.approve).toHaveBeenCalledWith(expect.objectContaining({ schoolId: SCHOOL }), MEMBER, null);
  });

  it("an adult with no account gets one created (invite); a live account is linked as it is", async () => {
    const fresh = setup();
    await decideDependent(fresh.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" });
    expect(fresh.accounts.ensureUser).toHaveBeenCalledWith("bia@exemplo.com", "Bia Souza");
    expect(fresh.store.approve).toHaveBeenCalledWith(expect.anything(), MEMBER, { plan: { kind: "invite_new" }, accountId: "99999999-9999-4999-8999-999999999999" });
    const live = setup({ account: { accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "active" } });
    await decideDependent(live.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" });
    expect(live.accounts.ensureUser).not.toHaveBeenCalled();
    expect(live.store.approve).toHaveBeenCalledWith(expect.anything(), MEMBER, { plan: { kind: "activate", accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  });

  it("a suspended account is refused with a message that sends the staff to the refusal", async () => {
    const { deps, store } = setup({ account: { accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "suspended" } });
    const r = await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" });
    expect(r).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(store.approve).not.toHaveBeenCalled();
  });

  it("D99: deciding on the own family is forbidden; the rules the transaction re-checks keep the request pending", async () => {
    const own = setup({ approve: "own_household" });
    expect(await decideDependent(own.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    const inactive = setup({ approve: "holder_inactive" });
    expect(await decideDependent(inactive.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    const card = setup({ approve: "account_has_card" });
    expect(await decideDependent(card.deps, { ...STAFF, clientKind: "company" }, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { message: expect.stringContaining("empresa") } });
    const taken = setup({ approve: "email_taken" });
    expect(await decideDependent(taken.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "CONFLICT" } });
  });

  it("cheap refusals come before any account work: no orphan Auth user, no approval", async () => {
    for (const refusal of ["own_household", "holder_inactive", "not_enabled", "card_inactive"] as const) {
      const { deps, store, accounts } = setup();
      store.contact.mockResolvedValueOnce({ fullName: "Bia Souza", email: "bia@exemplo.com", adult: true, refusal });
      expect(await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false });
      expect(accounts.byEmail).not.toHaveBeenCalled();
      expect(accounts.ensureUser).not.toHaveBeenCalled();
      expect(store.approve).not.toHaveBeenCalled();
    }
  });

  it("D99: the staff's own account as the adult's login is refused before an account is made", async () => {
    const { deps, store, accounts } = setup({ account: { accountId: ME.accountId, status: "active" } });
    expect(await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(accounts.ensureUser).not.toHaveBeenCalled();
    expect(store.approve).not.toHaveBeenCalled();
  });

  it("an inactive dependent card and an 18th-birthday race are typed answers, not exceptions", async () => {
    const card = setup({ approve: "card_inactive" });
    expect(await decideDependent(card.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("Reative") } });
    const race = setup({ approve: "login_required" });
    expect(await decideDependent(race.deps, STAFF, { memberId: MEMBER, decision: "approve", reason: "" })).toMatchObject({ success: false, error: { code: "CONFLICT" } });
  });

  it("a refusal needs its reason; only staff of a school decide", async () => {
    const { deps, store } = setup();
    expect(await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "reject", reason: "no" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    expect(await decideDependent(deps, STAFF, { memberId: MEMBER, decision: "reject", reason: "Documento ilegível" })).toEqual({ success: true, data: { decision: "reject" } });
    expect(store.reject).toHaveBeenCalledWith(expect.objectContaining({ schoolId: SCHOOL }), MEMBER, "Documento ilegível");
    expect(await decideDependent(deps, { ...STAFF, schoolId: null }, { memberId: MEMBER, decision: "reject", reason: "Documento ilegível" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});

describe("reactivateDependent", () => {
  it("the staff reactivate; every typed refusal is a message and D99 is forbidden", async () => {
    const { deps, store } = setup();
    expect(await reactivateDependent(deps, STAFF, { memberId: MEMBER })).toEqual({ success: true, data: { reactivated: true } });
    expect(store.reactivate).toHaveBeenCalledWith(expect.objectContaining({ schoolId: SCHOOL }), MEMBER);
    const cases: Array<[ReactivateOutcome, string]> = [["own_household", "FORBIDDEN"], ["holder_inactive", "PRECONDITION_FAILED"], ["not_suspended", "PRECONDITION_FAILED"], ["not_found", "NOT_FOUND"]];
    for (const [outcome, code] of cases) {
      store.reactivate.mockResolvedValueOnce(outcome);
      expect(await reactivateDependent(deps, STAFF, { memberId: MEMBER })).toMatchObject({ success: false, error: { code } });
    }
  });

  it("only staff of a school, with a valid id, and inside the write budget", async () => {
    const { deps } = setup();
    expect(await reactivateDependent(deps, { ...STAFF, schoolId: null }, { memberId: MEMBER })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await reactivateDependent(deps, STAFF, { memberId: "x" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    const limited = setup({ limited: true });
    expect(await reactivateDependent(limited.deps, STAFF, { memberId: MEMBER })).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(limited.store.reactivate).not.toHaveBeenCalled();
  });
});

describe("inviteDependentAccess", () => {
  it("a new address is created and invited, a live account is linked, the outbox is kicked", async () => {
    const fresh = setup();
    expect(await inviteDependentAccess(fresh.deps, STAFF, { memberId: MEMBER, email: " Bia@Exemplo.com " })).toEqual({ success: true, data: { invited: true } });
    expect(fresh.store.invite).toHaveBeenCalledWith(expect.anything(), MEMBER, "bia@exemplo.com", { plan: { kind: "invite_new" }, accountId: "99999999-9999-4999-8999-999999999999" });
    expect(fresh.deps.outbox.deliverSoon).toHaveBeenCalledOnce();
    const live = setup({ account: { accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "active" } });
    await inviteDependentAccess(live.deps, STAFF, { memberId: MEMBER, email: "bia@exemplo.com" });
    expect(live.accounts.ensureUser).not.toHaveBeenCalled();
  });

  it("refusals (own family, minor, already has a login) and a bad e-mail never create an account", async () => {
    for (const refusal of ["own_household", "holder_inactive", "not_adult", "has_login"] as const) {
      const { deps, store, accounts } = setup();
      store.inviteContact.mockResolvedValueOnce({ fullName: "Bia Souza", refusal });
      expect(await inviteDependentAccess(deps, STAFF, { memberId: MEMBER, email: "bia@exemplo.com" })).toMatchObject({ success: false });
      expect(accounts.ensureUser).not.toHaveBeenCalled();
      expect(store.invite).not.toHaveBeenCalled();
    }
    const bad = setup();
    expect(await inviteDependentAccess(bad.deps, STAFF, { memberId: MEMBER, email: "nao-e-email" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
    const own = setup({ account: { accountId: ME.accountId, status: "active" } });
    expect(await inviteDependentAccess(own.deps, STAFF, { memberId: MEMBER, email: "eu@exemplo.com" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(own.store.invite).not.toHaveBeenCalled();
  });

  it("a taken e-mail inside the transaction is a field error; a suspended account is refused", async () => {
    const taken = setup();
    taken.store.invite.mockResolvedValueOnce("email_taken");
    expect(await inviteDependentAccess(taken.deps, STAFF, { memberId: MEMBER, email: "bia@exemplo.com" })).toMatchObject({ success: false, error: { code: "CONFLICT", fields: { email: expect.any(Array) } } });
    const suspended = setup({ account: { accountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "suspended" } });
    expect(await inviteDependentAccess(suspended.deps, STAFF, { memberId: MEMBER, email: "bia@exemplo.com" })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });
});

describe("removing", () => {
  it("the holder removes with a reason; the store is told who asks", async () => {
    const { deps, store } = setup();
    expect(await removeOwnDependent(deps, HOLDER_ACTOR, { memberId: MEMBER, reason: "Mudou de cidade" })).toEqual({ success: true, data: { removed: true } });
    expect(store.remove).toHaveBeenCalledWith({ by: "holder", holder: expect.objectContaining({ memberId: HOLDER }) }, MEMBER, "Mudou de cidade");
    expect(await removeOwnDependent(deps, HOLDER_ACTOR, { memberId: MEMBER, reason: "" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("staff remove for their school and are refused on their own family", async () => {
    const { deps, store } = setup();
    store.remove.mockResolvedValueOnce("own_household");
    expect(await removeDependentAsStaff(deps, STAFF, { memberId: MEMBER, reason: "Fim do vínculo" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    store.remove.mockResolvedValueOnce("not_found");
    expect(await removeDependentAsStaff(deps, STAFF, { memberId: MEMBER, reason: "Fim do vínculo" })).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await removeDependentAsStaff(deps, { ...STAFF, schoolId: null }, { memberId: MEMBER, reason: "Fim do vínculo" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});

describe("setDependentsEnabled", () => {
  const platform = { ...ME, isSuperAdmin: true };
  const run = (isSuperAdmin: boolean, outcome: "ok" | "unchanged" | "not_found" = "ok") => {
    const store = { set: vi.fn(async () => outcome) };
    const deps = { store, limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) } };
    return { deps, store, call: () => setDependentsEnabled(deps, { ...platform, isSuperAdmin }, { schoolId: SCHOOL, enabled: "true", reason: "Contrato assinado em 2026" }) };
  };

  it("only the super admin", async () => {
    const { call, store } = run(false);
    expect(await call()).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(store.set).not.toHaveBeenCalled();
  });

  it("writes the flag with its reason, and says when nothing changed", async () => {
    const ok = run(true);
    expect(await ok.call()).toEqual({ success: true, data: { enabled: true } });
    expect(ok.store.set).toHaveBeenCalledWith(SCHOOL, true, "Contrato assinado em 2026", expect.objectContaining({ accountId: ME.accountId }));
    expect(await run(true, "unchanged").call()).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(await run(true, "not_found").call()).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });
});

describe("notices", () => {
  const SITE = "https://app.exemplo.com.br";

  it("the words follow the client kind, the dependent shows by first name and values are escaped", () => {
    const school = buildNotice({ kind: "dependent_rejected", to: "a@b.co", data: { dependentFirstName: "Ana", schoolName: "Escola <Modelo>", clientKind: "school", reason: "Documento ilegível" } }, SITE)!;
    expect(school.subject).toBe("O pedido de dependente de Ana foi recusado");
    expect(school.html).toContain("Escola &lt;Modelo&gt;");
    expect(school.text).toContain("Motivo: Documento ilegível");
    const company = buildNotice({ kind: "dependent_requested", to: ["a@b.co"], data: { schoolName: "Acme", clientKind: "company" } }, SITE)!;
    expect(company.text).toContain("empresa Acme");
    expect(company.text).toContain("do RH");
  });

  it("an approval or a refusal without the dependent's name sends nothing", () => {
    expect(buildNotice({ kind: "dependent_approved", to: "a@b.co", data: { schoolName: "Escola" } }, SITE)).toBeNull();
    expect(buildNotice({ kind: "dependent_linked", to: "a@b.co", data: { schoolName: "Escola" } }, SITE)).not.toBeNull();
  });
});
