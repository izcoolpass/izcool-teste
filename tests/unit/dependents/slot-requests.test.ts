import { describe, expect, it, vi } from "vitest";
import { removeDependentAsPlatform } from "@/modules/dependents/application/dependents";
import type { DependentDeps, SlotDecider, SlotDecisionOutcome, SlotRequestDeps, SlotRequestOutcome, SlotSwitchOutcome } from "@/modules/dependents/application/ports";
import { decideSlotRelease, requestSlotRelease, setSlotRequestsEnabled } from "@/modules/dependents/application/slot-requests";
import { historyActorLabel, historyActorOf, historyEventOf, removalNotices, slotDecisionNotice } from "@/modules/dependents/domain/notices";
import { decideSlotReleaseInput, requestSlotReleaseInput, slotRequestEligibility, type SlotLockFacts } from "@/modules/dependents/domain/slot-request";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const HOLDER = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";
const MEMBER = "66666666-6666-4666-8666-666666666666";
const ME = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: "1.2.3.4" };

describe("slotRequestEligibility (D160)", () => {
  const NOW = "2026-12-11T12:00:00.000Z";
  const base: SlotLockFacts = { switchOn: true, live: false, lockedUntil: "2027-03-01T00:00:00.000Z", removedAt: "2026-11-11T12:00:00.000Z", alreadyRequested: false };

  it("eligible exactly 30 days after the removal", () => {
    expect(slotRequestEligibility(base, NOW)).toEqual({ kind: "eligible" });
  });

  it("too soon one millisecond before the 30 days, with the first allowed instant", () => {
    expect(slotRequestEligibility({ ...base, removedAt: "2026-11-11T12:00:00.001Z" }, NOW)).toEqual({ kind: "too_soon", from: "2026-12-11T12:00:00.001Z" });
  });

  it("the switch off wins over everything", () => {
    expect(slotRequestEligibility({ ...base, switchOn: false, lockedUntil: null }, NOW)).toEqual({ kind: "switch_off" });
  });

  it("a free, occupied, expired or never-removed slot has nothing to free", () => {
    expect(slotRequestEligibility({ ...base, lockedUntil: null }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, lockedUntil: "2026-12-11T12:00:00.000Z" }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, live: true }, NOW).kind).toBe("not_locked");
    expect(slotRequestEligibility({ ...base, removedAt: null }, NOW).kind).toBe("not_locked");
  });

  it("one request per lock: a decided or pending one blocks a second", () => {
    expect(slotRequestEligibility({ ...base, alreadyRequested: true }, NOW)).toEqual({ kind: "already_requested" });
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
    setSwitch: vi.fn(async () => over.switch ?? ("ok" as SlotSwitchOutcome)),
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
    expect(await run({ kind: "too_soon", from: "2027-01-10T12:00:00.000Z" })).toMatchObject({ error: { code: "PRECONDITION_FAILED", message: expect.stringContaining("10/01/2027") } });
    expect(await run({ kind: "already_requested" })).toMatchObject({ error: { code: "CONFLICT" } });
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
    expect(await decideSlotRelease(setup({ decide: "already_decided" }).deps, ADMIN, { requestId: REQUEST, decision: "approve" })).toMatchObject({ error: { code: "CONFLICT" } });
  });
});

describe("setSlotRequestsEnabled", () => {
  it("the institution's admin needs no reason; the super admin needs the school and a reason", async () => {
    const { deps, store } = setup();
    expect(await setSlotRequestsEnabled(deps, ADMIN, { enabled: "true" })).toEqual({ success: true, data: { enabled: true } });
    expect(store.setSwitch).toHaveBeenLastCalledWith(expect.objectContaining({ by: "institution", schoolId: SCHOOL }), true, null);
    expect(await setSlotRequestsEnabled(deps, PLATFORM, { schoolId: SCHOOL, enabled: "false" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await setSlotRequestsEnabled(deps, PLATFORM, { schoolId: SCHOOL, enabled: "false", reason: "Pedido do contrato" })).toMatchObject({ success: true });
    expect(store.setSwitch).toHaveBeenLastCalledWith(expect.objectContaining({ by: "platform", schoolId: SCHOOL }), false, "Pedido do contrato");
    expect(await setSlotRequestsEnabled(deps, NOBODY, { enabled: "true" })).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("nothing changed is a precondition failure", async () => {
    expect(await setSlotRequestsEnabled(setup({ switch: "unchanged" }).deps, ADMIN, { enabled: "true" })).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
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
