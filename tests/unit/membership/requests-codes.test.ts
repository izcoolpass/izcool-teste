import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { issueActivationCodes } from "@/modules/membership/application/activation-codes";
import { requestChange, reviewChangeRequest } from "@/modules/membership/application/change-requests";
import { revealRequestedCpf } from "@/modules/membership/application/cpf-access";
import type { MemberCorrection, MembershipDeps } from "@/modules/membership/application/ports";
import { generateActivationCode, issueCodesInput } from "@/modules/membership/domain/activation-codes";
import { changeRequestInput } from "@/modules/membership/domain/change-request";
import { parseActivationCode } from "@/shared/domain/activation-code";
import { CODE_ALPHABET } from "@/shared/domain/member-code";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const REQUEST = "55555555-5555-4555-8555-555555555555";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const SELF = { accountId: "33333333-3333-4333-8333-333333333333", requestIp: null, memberId: MEMBER, schoolId: SCHOOL };

function deps(overrides: Partial<MembershipDeps> = {}, exhausted: string[] = []): MembershipDeps {
  let n = 0;
  return {
    store: { schoolToday: vi.fn(), holderByCpf: vi.fn(), insertMember: vi.fn(), setStatus: vi.fn(), revealCpf: vi.fn(), revealEmail: vi.fn() },
    cpf: { digest: vi.fn((c: string) => `digest-${c}`), seal: vi.fn((c: string) => `sealed-${c}`), open: vi.fn() },
    limiter: {
      hit: vi.fn(async (checks: readonly RateCheck[]) => ({ allowed: !checks.some((c) => exhausted.includes(c.rule.bucket.split(".")[0]!)), retryAfterSeconds: 60 })),
    },
    events: { record: vi.fn(async () => undefined) },
    imports: { snapshot: vi.fn(), apply: vi.fn() },
    tokens: { sign: vi.fn(), verify: vi.fn() },
    codes: { issue: vi.fn(async (_s, _i, digests: readonly string[]) => digests.map((_, i) => ({ ord: i + 1, memberId: `m${i + 1}`, fullName: `Pessoa ${i + 1}`, memberCode: `KNN-${i + 1}`, detail: null }))) },
    codeCrypto: { generate: vi.fn(() => `ABCD${String(++n).padStart(4, "2")}`), digest: vi.fn((c: string) => `d-${c}`) },
    requests: { create: vi.fn(async () => "ok" as const), approve: vi.fn(async () => "ok" as const), reject: vi.fn(async () => "ok" as const), revealRequestedCpf: vi.fn(async () => null) },
    requestedValue: { seal: vi.fn((v: string) => `rv-${v}`), open: vi.fn((s: string) => s.replace(/^rv-/, "")) },
    photos: { createDraft: vi.fn(), submit: vi.fn(), review: vi.fn(), viewable: vi.fn() },
    photoFiles: { put: vi.fn(), remove: vi.fn(), purgeRetired: vi.fn(async () => 0), discardDrafts: vi.fn(), discardHouseholdDrafts: vi.fn(), read: vi.fn() },
    images: { portrait: vi.fn() },
    newId: () => "66666666-6666-4666-8666-666666666666",
    hash: () => "h",
    now: () => 0,
    ...overrides,
  };
}

describe("activation code generation (US3.5)", () => {
  it("draws 8 characters from the unambiguous alphabet, parseable by the activation flow", () => {
    const code = generateActivationCode(() => 0);
    expect(code).toBe(CODE_ALPHABET[0]!.repeat(8));
    let i = 0;
    const varied = generateActivationCode((n) => i++ % n);
    expect(parseActivationCode(varied)).toBe(varied);
  });

  it("validates the batch: 1–500 codes, replace only when opted in, blank class group means all", () => {
    expect(issueCodesInput.parse({ kind: "student", classGroup: " ", quantity: "20", replace: "" })).toEqual({ kind: "student", classGroup: null, quantity: 20, replace: false });
    expect(issueCodesInput.parse({ kind: "employee", classGroup: "", quantity: "1", replace: "on" }).replace).toBe(true);
    expect(issueCodesInput.safeParse({ kind: "student", classGroup: "", quantity: "501", replace: "" }).success).toBe(false);
    expect(issueCodesInput.safeParse({ kind: "student", classGroup: "", quantity: "0", replace: "" }).success).toBe(false);
    expect(issueCodesInput.safeParse({ kind: "dependent", classGroup: "", quantity: "1", replace: "" }).success).toBe(false);
  });

  it("ignores a class group sent with employees (it would silently match no one)", () => {
    expect(issueCodesInput.parse({ kind: "employee", classGroup: "ING-4B", quantity: "3", replace: "" }).classGroup).toBeNull();
    expect(issueCodesInput.parse({ kind: "student", classGroup: "ING-4B", quantity: "3", replace: "" }).classGroup).toBe("ING-4B");
  });
});

describe("issueActivationCodes", () => {
  const raw = { kind: "student", classGroup: "", quantity: "2", replace: "" };

  it("stores digests only and returns each plaintext once, formatted, matched by position", async () => {
    const d = deps();
    const result = await issueActivationCodes(d, STAFF, raw);
    if (!result.success) throw new Error(result.error.message);
    expect(d.codes.issue).toHaveBeenCalledWith(SCHOOL, { kind: "student", classGroup: null, replace: false }, ["d-ABCD2221", "d-ABCD2222"], STAFF);
    expect(result.data.codes.map((c) => [c.memberId, c.code])).toEqual([["m1", "ABCD-2221"], ["m2", "ABCD-2222"]]);
    expect(result.data.validDays).toBe(30);
  });

  it("never sends the same code twice in a batch", async () => {
    const same = ["AAAA2222", "AAAA2222", "BBBB3333"];
    const d = deps({ codeCrypto: { generate: vi.fn(() => same.shift() ?? "CCCC4444"), digest: (c: string) => `d-${c}` } });
    await issueActivationCodes(d, STAFF, raw);
    expect(d.codes.issue).toHaveBeenCalledWith(SCHOOL, expect.anything(), ["d-AAAA2222", "d-BBBB3333"], STAFF);
  });

  it("retries a digest collision with fresh codes, then gives up", async () => {
    const issue = vi.fn(async () => "collision" as const);
    const result = await issueActivationCodes(deps({ codes: { issue } }), STAFF, raw);
    expect(issue).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ success: false, error: { code: "UNAVAILABLE" } });
  });

  it("refuses non-school profiles and throttles per account and school", async () => {
    expect(await issueActivationCodes(deps(), { ...STAFF, schoolId: null }, raw)).toMatchObject({ error: { code: "FORBIDDEN" } });
    const d = deps({}, ["code_issue"]);
    expect(await issueActivationCodes(d, STAFF, raw)).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(d.codes.issue).not.toHaveBeenCalled();
  });
});

describe("correction requests (US3.4)", () => {
  it("normalizes the requested value: a CPF as 11 valid digits, a name with collapsed spaces", () => {
    expect(changeRequestInput.parse({ field: "cpf", value: "529.982.247-25" })).toEqual({ field: "cpf", value: "52998224725" });
    expect(changeRequestInput.parse({ field: "full_name", value: "  Ana   Souza " })).toEqual({ field: "full_name", value: "Ana Souza" });
    expect(changeRequestInput.safeParse({ field: "cpf", value: "111.111.111-11" }).success).toBe(false);
    expect(changeRequestInput.safeParse({ field: "full_name", value: "Al" }).success).toBe(false);
    expect(changeRequestInput.parse({ field: "birth_date", value: "05/03/2008" })).toEqual({ field: "birth_date", value: "2008-03-05" });
    expect(changeRequestInput.safeParse({ field: "birth_date", value: "31/02/2000" }).success).toBe(false);
    expect(changeRequestInput.safeParse({ field: "birth_date", value: "01/01/1850" }).success).toBe(false);
    expect(changeRequestInput.safeParse({ field: "phone", value: "01/01/2000" }).success).toBe(false);
  });

  it("a member files a sealed request for the active card only", async () => {
    const d = deps();
    expect(await requestChange(d, SELF, { field: "cpf", value: "529.982.247-25" })).toEqual({ success: true, data: { field: "cpf" } });
    expect(d.requests.create).toHaveBeenCalledWith(SELF, "cpf", "rv-52998224725");
    expect(await requestChange(d, { ...SELF, memberId: null }, { field: "cpf", value: "529.982.247-25" })).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("explains a field already pending (naming the field) and an inactive card", async () => {
    const pending = deps({ requests: { create: vi.fn(async () => "field_pending" as const), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn() } });
    expect(await requestChange(pending, SELF, { field: "cpf", value: "529.982.247-25" })).toMatchObject({
      success: false,
      error: { code: "PRECONDITION_FAILED", message: "Você já tem um pedido de correção de CPF aguardando a escola. Espere a resposta antes de pedir outro." },
    });
    expect(await requestChange(pending, SELF, { field: "full_name", value: "Ana Souza" })).toMatchObject({
      error: { message: expect.stringContaining("correção de nome aguardando") },
    });
    const inactive = deps({ requests: { create: vi.fn(async () => "card_inactive" as const), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn() } });
    expect(await requestChange(inactive, SELF, { field: "full_name", value: "Ana Souza" })).toMatchObject({
      success: false,
      error: { code: "PRECONDITION_FAILED", message: "Sua carteirinha não está ativa. Fale com a escola para corrigir seus dados." },
    });
  });

  it("a birth date request is sealed as an ISO day and refuses the future", async () => {
    const d = deps({ now: () => Date.UTC(2026, 10, 23) });
    expect(await requestChange(d, SELF, { field: "birth_date", value: "05/03/2008" })).toEqual({ success: true, data: { field: "birth_date" } });
    expect(d.requests.create).toHaveBeenCalledWith(SELF, "birth_date", "rv-2008-03-05");
    const future = await requestChange(d, SELF, { field: "birth_date", value: "05/03/2030" });
    expect(future).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { value: [expect.any(String)] } } });
  });

  it("approving a birth date correction hands the stored ISO day to the card", async () => {
    let correction: MemberCorrection | null = null;
    const approve = vi.fn(async (_s: string, _r: string, _a: unknown, build: (f: "birth_date", v: string) => MemberCorrection) => {
      correction = build("birth_date", "rv-2008-03-05");
      return "ok" as const;
    });
    const d = deps({ requests: { create: vi.fn(), approve, reject: vi.fn(), revealRequestedCpf: vi.fn() } });
    await reviewChangeRequest(d, STAFF, { requestId: REQUEST, decision: "approve", reason: "" });
    expect(correction).toEqual({ field: "birth_date", birthDate: "2008-03-05" });
  });

  it("approving a CPF correction re-seals the opened value and digests it for the registry", async () => {
    let correction: MemberCorrection | null = null;
    const approve = vi.fn(async (_s: string, _r: string, _a: unknown, build: (f: "cpf" | "full_name", v: string) => MemberCorrection) => {
      correction = build("cpf", "rv-52998224725");
      return "ok" as const;
    });
    const d = deps({ requests: { create: vi.fn(), approve, reject: vi.fn(), revealRequestedCpf: vi.fn() } });
    expect(await reviewChangeRequest(d, STAFF, { requestId: REQUEST, decision: "approve", reason: "" })).toEqual({ success: true, data: { decision: "approve" } });
    expect(correction).toEqual({ field: "cpf", cpfDigest: "digest-52998224725", cpfSealed: "sealed-52998224725" });
  });

  it("a rejection needs a reason; decided, missing and taken-CPF outcomes are explained", async () => {
    const d = deps();
    expect(await reviewChangeRequest(d, STAFF, { requestId: REQUEST, decision: "reject", reason: "" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(d.requests.reject).not.toHaveBeenCalled();
    expect(await reviewChangeRequest(d, STAFF, { requestId: REQUEST, decision: "reject", reason: "Documento ilegível" })).toMatchObject({ success: true });
    expect(d.requests.reject).toHaveBeenCalledWith(SCHOOL, REQUEST, "Documento ilegível", STAFF);

    for (const [outcome, code] of [["already_decided", "CONFLICT"], ["not_found", "NOT_FOUND"], ["cpf_taken", "CONFLICT"], ["own_card", "FORBIDDEN"]] as const) {
      const other = deps({ requests: { create: vi.fn(), approve: vi.fn(async () => outcome), reject: vi.fn(), revealRequestedCpf: vi.fn() } });
      expect(await reviewChangeRequest(other, STAFF, { requestId: REQUEST, decision: "approve", reason: "" })).toMatchObject({ error: { code } });
    }
    expect(await reviewChangeRequest(d, { ...STAFF, schoolId: null }, { requestId: REQUEST, decision: "approve", reason: "" })).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});

describe("revealRequestedCpf (D99)", () => {
  it("opens the requested CPF of a pending correction, within the reveal budget", async () => {
    const d = deps({ requests: { create: vi.fn(), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn(async () => "rv-52998224725") } });
    expect(await revealRequestedCpf(d, STAFF, { requestId: REQUEST })).toEqual({ success: true, data: { cpf: "529.982.247-25" } });
    expect(d.requests.revealRequestedCpf).toHaveBeenCalledWith(SCHOOL, REQUEST, STAFF);
  });

  it("refuses other profiles, bad ids and requests that are not a pending CPF correction", async () => {
    const d = deps();
    expect(await revealRequestedCpf(d, { ...STAFF, schoolId: null }, { requestId: REQUEST })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await revealRequestedCpf(d, STAFF, { requestId: "x" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await revealRequestedCpf(d, STAFF, { requestId: REQUEST })).toMatchObject({ error: { code: "NOT_FOUND" } });
  });
});
