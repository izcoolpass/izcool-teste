import { describe, expect, it, vi } from "vitest";
import { removeDependentAsPlatform } from "@/modules/dependents/application/dependents";
import type { DependentDeps, SlotDecider, SlotDecisionOutcome, SlotRequestDeps, SlotRequestOutcome, SlotSwitchOutcome } from "@/modules/dependents/application/ports";
import { decideSlotRelease, requestSlotRelease, saveSlotRules } from "@/modules/dependents/application/slot-requests";
import { historyActorLabel, historyActorOf, historyEventOf, removalNotices, slotDecisionNotice } from "@/modules/dependents/domain/notices";
import {
  decideSlotReleaseInput, requestSlotReleaseInput, schoolSlotRulesInput, SLOT_LIMIT_MONTHS_DEFAULT, SLOT_LIMIT_MONTHS_OPTIONS, SLOT_WAIT_DAYS_DEFAULT, SLOT_WAIT_DAYS_OPTIONS,
  slotRequestEligibility, slotWaitText, type SlotLockFacts,
} from "@/modules/dependents/domain/slot-request";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const HOLDER = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";
const MEMBER = "66666666-6666-4666-8666-666666666666";
const ME = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: "1.2.3.4" };

describe("slotRequestEligibility (D180)", () => {
  const NOW = "2026-12-11T12:00:00.000Z";
  const base: SlotLockFacts = {
    switchOn: true, waitDays: 30, live: false, lockedUntil: "2027-03-01T00:00:00.000Z", removedAt: "2026-11-11T12:00:00.000Z",
    requestPending: false, refusedAt: null, limitUntil: null,
  };

  it("eligible exactly N days after the removal, for each option", () => {
    expect(slotRequestEligibility(base, NOW)).toEqual({ kind: "eligible" });
    for (const waitDays of SLOT_WAIT_DAYS_OPTIONS) {
      const removedAt = new Date(Date.parse(NOW) - waitDays * 86_400_000).toISOString();
      expect(slotRequestEligibility({ ...base, waitDays, removedAt }, NOW)).toEqual({ kind: "eligible" });
      expect(slotRequestEligibility({ ...base, waitDays, removedAt: new Date(Date.parse(removedAt) + 1).toISOString() }, NOW)).toMatchObject({ kind: "too_soon", after: "removal" });
    }
  });

  it("too soon after the removal, with the first allowed instant", () => {
    expect(slotRequestEligibility({ ...base, removedAt: "2026-11-11T12:00:00.001Z" }, NOW)).toEqual({ kind: "too_soon", from: "2026-12-11T12:00:00.001Z", after: "removal" });
    expect(slotRequestEligibility({ ...base, waitDays: 7, removedAt: "2026-12-08T12:00:00.000Z" }, NOW)).toEqual({ kind: "too_soon", from: "2026-12-15T12:00:00.000Z", after: "removal" });
  });

  it("after a refusal of this lock the wait counts from the refusal", () => {
    expect(slotRequestEligibility({ ...base, waitDays: 7, refusedAt: "2026-12-08T12:00:00.000Z" }, NOW)).toEqual({ kind: "too_soon", from: "2026-12-15T12:00:00.000Z", after: "refusal" });
    expect(slotRequestEligibility({ ...base, waitDays: 7, refusedAt: "2026-12-04T12:00:00.000Z" }, NOW)).toEqual({ kind: "eligible" });
  });

  it("a date at or after the end of the lock is no promise: from is null", () => {
    expect(slotRequestEligibility({ ...base, lockedUntil: "2026-12-14T00:00:00.000Z", waitDays: 7, removedAt: "2026-12-08T12:00:00.000Z" }, NOW)).toEqual({ kind: "too_soon", from: null, after: "removal" });
    expect(slotRequestEligibility({ ...base, lockedUntil: "2026-12-20T00:00:00.000Z", limitUntil: "2026-12-20T00:00:00.000Z" }, NOW)).toEqual({ kind: "limit_reached", from: null });
  });

  it("the limit: from is the end of the limit while it runs; an ended one is ignored", () => {
    expect(slotRequestEligibility({ ...base, limitUntil: "2027-01-15T00:00:00.000Z" }, NOW)).toEqual({ kind: "limit_reached", from: "2027-01-15T00:00:00.000Z" });
    expect(slotRequestEligibility({ ...base, limitUntil: "2026-12-11T12:00:00.000Z" }, NOW)).toEqual({ kind: "eligible" });
  });

  it("a request waiting, on this slot or another, blocks", () => {
    expect(slotRequestEligibility({ ...base, requestPending: true }, NOW)).toEqual({ kind: "request_pending" });
  });

  it("the order: switch off, not locked, pending, limit, too soon", () => {
    const all = { ...base, requestPending: true, limitUntil: "2027-01-15T00:00:00.000Z", removedAt: "2026-12-10T12:00:00.000Z" };
    expect(slotRequestEligibility({ ...all, switchOn: false, lockedUntil: null }, NOW)).toEqual({ kind: "switch_off" });
    expect(slotRequestEligibility({ ...all, live: true }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility(all, NOW).kind).toBe("request_pending");
    expect(slotRequestEligibility({ ...all, requestPending: false }, NOW).kind).toBe("limit_reached");
    expect(slotRequestEligibility({ ...all, requestPending: false, limitUntil: null }, NOW).kind).toBe("too_soon");
  });

  it("a free, occupied, expired or never-removed slot has nothing to free", () => {
    expect(slotRequestEligibility({ ...base, lockedUntil: null }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, lockedUntil: "2026-12-11T12:00:00.000Z" }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, live: true }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, removedAt: null }, NOW).kind).toBe("not_locked");
  });
});

describe("slotWaitText (D180)", () => {
  const fmt = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
  it("says what the holder can do next, in the words of the page", () => {
    expect(slotWaitText({ kind: "request_pending" }, fmt)).toBe("Você já tem um pedido em análise. Espere a resposta para pedir outra vaga.");
    expect(slotWaitText({ kind: "limit_reached", from: "2027-06-01T00:00:00.000Z" }, fmt)).toBe("Você já teve uma vaga liberada. O próximo pedido pode ser feito a partir de 01/06/2027.");
    expect(slotWaitText({ kind: "too_soon", from: "2027-01-10T00:00:00.000Z", after: "removal" }, fmt)).toBe("Você pode pedir para liberar esta vaga a partir de 10/01/2027.");
    expect(slotWaitText({ kind: "too_soon", from: "2027-01-10T00:00:00.000Z", after: "refusal" }, fmt)).toBe("Você pode pedir de novo a partir de 10/01/2027.");
    expect(slotWaitText({ kind: "too_soon", from: null, after: "removal" }, fmt)).toContain("libera sozinha");
    expect(slotWaitText({ kind: "limit_reached", from: null }, fmt)).toContain("libera sozinha");
    expect(slotWaitText({ kind: "eligible" }, fmt)).toBeNull();
  });
});

describe("rules inputs (D180)", () => {
  const ok = { enabled: "true", waitDays: "15", limitMonths: "3" };
  it("only the listed options pass, and the defaults are among them", () => {
    expect(schoolSlotRulesInput.parse(ok)).toEqual({ enabled: true, waitDays: 15, limitMonths: 3 });
    expect(SLOT_WAIT_DAYS_OPTIONS).toContain(SLOT_WAIT_DAYS_DEFAULT);
    expect(SLOT_LIMIT_MONTHS_OPTIONS).toContain(SLOT_LIMIT_MONTHS_DEFAULT);
    for (const waitDays of ["0", "8", "31", "abc", ""]) expect(schoolSlotRulesInput.safeParse({ ...ok, waitDays }).success).toBe(false);
    for (const limitMonths of ["0", "2", "24", "abc", ""]) expect(schoolSlotRulesInput.safeParse({ ...ok, limitMonths }).success).toBe(false);
    expect(schoolSlotRulesInput.safeParse({ ...ok, enabled: "maybe" }).success).toBe(false);
  });
});

describe("inputs", () => {
  it("the holder's reason is 10 to 500 characters; the slot is 1 to 4", () => {
    expect(requestSlotReleaseInput.safeParse({ slotIndex: "2", reason: "Curto" }).success).toBe(false);
    expect(requestSlotReleaseInput.safeParse({ slotIndex: "5", reason: "Mudou de cidade e não usa mais" }).success).toBe(false);
    expect(requestSlotReleaseInput.safeParse({ slotIndex: "2", reason: "x".repeat(501) }).success).toBe(false);
    expect(requestSlotReleaseInput.parse({ slotIndex: "2", reason: "  Mudou de cidade e não usa mais  " })).toEqual({ slotIndex: 2, reason: "Mudou de cidade e não usa mais" });
  });

  it("refusing needs 10 to 300 characters; approving needs none", () => {
    expect(decideSlotReleaseInput.safeParse({ requestId: REQUEST, decision: "reject", reason: "Não" }).success).toBe(false);
    expect(decideSlotReleaseInput.safeParse({ requestId: REQUEST, decision: "reject", reason: "x".repeat(301) }).success).toBe(false);
    expect(decideSlotReleaseInput.safeParse({ requestId: REQUEST, decision: "approve" }).success).toBe(true);
  });
});

describe("notice copy", () => {
  it("removal: the role, never a person; first name and reason", () => {
    const school = removalNotices("institution", "school", "Ana", "Saiu da família");
    expect(school.holder).toEqual({ title: "Dependente removido", body: "A coordenação removeu Ana dos seus dependentes. Motivo: Saiu da família", link: "/carteirinha/dependentes" });
    expect(school.dependent.body).toBe("A coordenação encerrou a sua carteirinha de dependente. Motivo: Saiu da família");
    expect(removalNotices("institution", "company", "Ana", "x").holder.body).toMatch(/^O RH removeu Ana/);
    expect(removalNotices("platform", "company", "Ana", "x").holder.body).toMatch(/^A plataforma removeu Ana/);
  });

  it("slot decision: approve frees, reject names the reason and the end of the lock", () => {
    expect(slotDecisionNotice("approve", "institution", "school", 2, null, "2027-03-01").body).toBe("A coordenação liberou a vaga 2 de dependente. Você já pode pedir um dependente nela.");
    expect(slotDecisionNotice("reject", "institution", "company", 1, "Regra interna da empresa", "2027-03-01")).toMatchObject({
      title: "Pedido de vaga recusado", body: "O RH recusou o pedido para liberar a vaga 1. Motivo: Regra interna da empresa. A vaga libera em 01/03/2027.",
    });
  });

  it("history: events from the audit actions, the actor from `by` or the author", () => {
    expect(historyEventOf("dependent_slot.decided", "approve")).toBe("slot_release_approved");
    expect(historyEventOf("dependent_slot.decided", "reject")).toBe("slot_release_rejected");
    expect(historyEventOf("dependent.invited", null)).toBeNull();
    expect(historyActorOf("staff", false, true)).toBe("institution");
    expect(historyActorOf("platform", false, true)).toBe("platform");
    expect(historyActorOf(null, true, true)).toBe("holder");
    expect(historyActorOf(null, false, false)).toBe("system");
    expect(historyActorLabel("institution", "company")).toBe("RH");
    expect(historyActorLabel("holder", "school")).toBe("Titular");
  });
});

function setup(over: { request?: SlotRequestOutcome; decide?: SlotDecisionOutcome; switch?: SlotSwitchOutcome; limited?: boolean } = {}) {
  const store = {
    request: vi.fn(async () => over.request ?? ({ kind: "created", requestId: REQUEST } as SlotRequestOutcome)),
    decide: vi.fn(async () => over.decide ?? ("ok" as SlotDecisionOutcome)),
    setRules: vi.fn(async () => over.switch ?? ("ok" as SlotSwitchOutcome)),
  };
  const deps: SlotRequestDeps = { store, limiter: { hit: vi.fn(async () => ({ allowed: !over.limited, retryAfterSeconds: 60 })) }, events: { record: vi.fn(async () => undefined) } };
  return { deps, store };
}

const HOLDER_ACTOR = { ...ME, memberId: HOLDER, schoolId: SCHOOL, clientKind: "school" as const };
const ADMIN: SlotDecider = { ...ME, by: "institution", schoolId: SCHOOL, clientKind: "school" };
const PLATFORM: SlotDecider = { ...ME, by: "platform", schoolId: null };
const NOBODY: SlotDecider = { ...ME, by: null, schoolId: null };
const FORM = { slotIndex: "1", reason: "Meu filho saiu e a vaga ficou parada" };

describe("requestSlotRelease", () => {
  it("only the holder's own card asks; the store gets the slot and the trimmed reason", async () => {
    const { deps, store } = setup();
    expect(await requestSlotRelease(deps, { ...HOLDER_ACTOR, memberId: null }, FORM)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await requestSlotRelease(deps, HOLDER_ACTOR, FORM)).toEqual({ success: true, data: { requestId: REQUEST } });
    expect(store.request).toHaveBeenCalledWith(expect.objectContaining({ memberId: HOLDER, schoolId: SCHOOL }), 1, FORM.reason);
  });

  it("each refusal says what happens", async () => {
    const run = async (request: SlotRequestOutcome) => requestSlotRelease(setup({ request }).deps, HOLDER_ACTOR, FORM);
    expect(await run({ kind: "too_soon", from: "2027-01-10T12:00:00.000Z", after: "removal" })).toMatchObject({ error: { code: "PRECONDITION_FAILED", message: "Você pode pedir para liberar esta vaga a partir de 10/01/2027." } });
    expect(await run({ kind: "too_soon", from: "2027-01-10T12:00:00.000Z", after: "refusal" })).toMatchObject({ error: { message: "Você pode pedir de novo a partir de 10/01/2027." } });
    expect(await run({ kind: "limit_reached", from: "2027-06-01T12:00:00.000Z" })).toMatchObject({ error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("01/06/2027") } });
    expect(await run({ kind: "request_pending" })).toMatchObject({ error: { code: "CONFLICT", message: expect.stringContaining("pedido em análise") } });
    expect(await run({ kind: "switch_off" })).toMatchObject({ error: { message: "Esta escola não recebe pedidos para liberar vagas." } });
    expect(await run({ kind: "not_locked" })).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
  });

  it("a short reason never reaches the store", async () => {
    const { deps, store } = setup();
    expect(await requestSlotRelease(deps, HOLDER_ACTOR, { ...FORM, reason: "curto" })).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { reason: expect.any(Array) } } });
    expect(store.request).not.toHaveBeenCalled();
  });
});

describe("decideSlotRelease", () => {
  it("the institution's admin decides for the school of the profile, ignoring a school in the form", async () => {
    const { deps, store } = setup();
    const other = "77777777-7777-4777-8777-777777777777";
    expect(await decideSlotRelease(deps, ADMIN, { requestId: REQUEST, schoolId: other, decision: "approve" })).toEqual({ success: true, data: { decision: "approve" } });
    expect(store.decide).toHaveBeenCalledWith(expect.objectContaining({ by: "institution", schoolId: SCHOOL }), REQUEST, "approve", null);
  });

  it("the super admin names the school; without it, refused", async () => {
    const { deps, store } = setup();
    expect(await decideSlotRelease(deps, PLATFORM, { requestId: REQUEST, decision: "reject", reason: "Fora da regra do contrato" })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await decideSlotRelease(deps, PLATFORM, { requestId: REQUEST, schoolId: SCHOOL, decision: "reject", reason: "Fora da regra do contrato" })).toMatchObject({ success: true });
    expect(store.decide).toHaveBeenCalledWith(expect.objectContaining({ by: "platform", schoolId: SCHOOL }), REQUEST, "reject", "Fora da regra do contrato");
  });

  it("secretaria and members are refused; D99 and a decided request are refusals", async () => {
    expect(await decideSlotRelease(setup().deps, NOBODY, { requestId: REQUEST, decision: "approve" })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await decideSlotRelease(setup({ decide: "own_household" }).deps, ADMIN, { requestId: REQUEST, decision: "approve" })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await decideSlotRelease(setup({ decide: "limit_reached" }).deps, ADMIN, { requestId: REQUEST, decision: "approve" })).toMatchObject({ error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("dentro do limite") } });
    expect(await decideSlotRelease(setup({ decide: "already_decided" }).deps, ADMIN, { requestId: REQUEST, decision: "approve" })).toMatchObject({ error: { code: "CONFLICT" } });
  });
});

describe("saveSlotRules", () => {
  const RULES = { enabled: "true", waitDays: "15", limitMonths: "12" };
  it("the institution's admin needs no reason; the super admin needs the school and a reason", async () => {
    const { deps, store } = setup();
    expect(await saveSlotRules(deps, ADMIN, RULES)).toEqual({ success: true, data: { enabled: true, waitDays: 15, limitMonths: 12 } });
    expect(store.setRules).toHaveBeenLastCalledWith(expect.objectContaining({ by: "institution", schoolId: SCHOOL }), { enabled: true, waitDays: 15, limitMonths: 12 }, null);
    expect(await saveSlotRules(deps, PLATFORM, { ...RULES, schoolId: SCHOOL })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await saveSlotRules(deps, PLATFORM, { ...RULES, schoolId: SCHOOL, enabled: "false", reason: "Pedido do contrato" })).toMatchObject({ success: true });
    expect(store.setRules).toHaveBeenLastCalledWith(expect.objectContaining({ by: "platform", schoolId: SCHOOL }), { enabled: false, waitDays: 15, limitMonths: 12 }, "Pedido do contrato");
    expect(await saveSlotRules(deps, NOBODY, RULES)).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("a number outside the options never reaches the store", async () => {
    const { deps, store } = setup();
    expect(await saveSlotRules(deps, ADMIN, { ...RULES, waitDays: "10" })).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { waitDays: expect.any(Array) } } });
    expect(await saveSlotRules(deps, ADMIN, { ...RULES, limitMonths: "2" })).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { limitMonths: expect.any(Array) } } });
    expect(store.setRules).not.toHaveBeenCalled();
  });

  it("nothing changed is a precondition failure", async () => {
    expect(await saveSlotRules(setup({ switch: "unchanged" }).deps, ADMIN, RULES)).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
  });
});

describe("removeDependentAsPlatform", () => {
  it("only the super admin, with the school and a reason of 10+; the store gets the platform remover", async () => {
    const remove = vi.fn(async () => "ok" as const);
    const deps = { store: { remove }, limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) } } as unknown as DependentDeps;
    expect(await removeDependentAsPlatform(deps, { ...ME, isSuperAdmin: false }, { schoolId: SCHOOL, memberId: MEMBER, reason: "Pedido do titular por e-mail" })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await removeDependentAsPlatform(deps, { ...ME, isSuperAdmin: true }, { schoolId: SCHOOL, memberId: MEMBER, reason: "curto" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await removeDependentAsPlatform(deps, { ...ME, isSuperAdmin: true }, { schoolId: SCHOOL, memberId: MEMBER, reason: "Pedido do titular por e-mail" })).toEqual({ success: true, data: { removed: true } });
    expect(remove).toHaveBeenCalledWith({ by: "platform", staff: { accountId: ME.accountId, requestIp: ME.requestIp, schoolId: SCHOOL } }, MEMBER, "Pedido do titular por e-mail");
  });
});
