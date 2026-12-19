import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { authorizeCpfSearch, revealMemberCpf, revealMemberEmail } from "@/modules/membership/application/cpf-access";
import { changeMemberStatus, createMember } from "@/modules/membership/application/members";
import type { MembershipDeps, MembershipStore } from "@/modules/membership/application/ports";
import { canTransition, memberInput } from "@/modules/membership/domain/member";
import { membershipErrorOf } from "@/modules/membership/infrastructure/member-sql";
import { addYears, parseBirthDate, parseCalendarDate } from "@/shared/domain/date";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const NO_SCHOOL = { ...STAFF, schoolId: null };
const TODAY = "2026-09-29";

const student = {
  kind: "student", fullName: "  Ana   Beatriz Souza ", cpf: "529.982.247-25", birthDate: "14/03/2008", email: " Ana@Mail.com ",
  phone: "(15) 99876-5432", enrollmentCode: "", course: "Engenharia", classGroup: "", validUntil: "31/12/2027",
};
const employee = { kind: "employee", fullName: "Carlos Lima", cpf: "52998224725", birthDate: "1980-01-20", email: "", phone: "", jobTitle: "Porteiro", department: "" };

function deps(overrides: Partial<MembershipStore> = {}, verdicts: Record<string, boolean> = {}): MembershipDeps {
  return {
    store: {
      schoolToday: vi.fn(async () => TODAY),
      holderByCpf: vi.fn(async () => null),
      insertMember: vi.fn(async () => ({ memberId: MEMBER })),
      setStatus: vi.fn(async () => "ok" as const),
      revealCpf: vi.fn(async () => "v1:k1:iv:body:tag"),
      revealEmail: vi.fn(async () => "ana.souza@mail.com"),
      ...overrides,
    },
    cpf: { digest: vi.fn(() => "d".repeat(64)), seal: vi.fn(() => "v1:k1:iv:body:tag"), open: vi.fn(() => "52998224725") },
    // A bucket prefix mapped to false is exhausted; everything else is allowed.
    limiter: {
      hit: vi.fn(async (checks: readonly RateCheck[]) => ({
        allowed: !checks.some((c) => verdicts[c.rule.bucket.split(".")[0]!] === false),
        retryAfterSeconds: 120,
      })),
    },
    events: { record: vi.fn(async () => undefined) },
    imports: { snapshot: vi.fn(), apply: vi.fn() },
    tokens: { sign: vi.fn(), verify: vi.fn() },
    codes: { issue: vi.fn() },
    codeCrypto: { generate: vi.fn(), digest: vi.fn() },
    requests: { create: vi.fn(), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn() },
    requestedValue: { seal: vi.fn(), open: vi.fn() },
    photos: { createDraft: vi.fn(), submit: vi.fn(), review: vi.fn(), viewable: vi.fn() },
    photoFiles: { put: vi.fn(), remove: vi.fn(), purgeRetired: vi.fn(async () => 0), discardDrafts: vi.fn(), discardHouseholdDrafts: vi.fn(), read: vi.fn() },
    images: { portrait: vi.fn() },
    newId: () => "66666666-6666-4666-8666-666666666666",
    hash: () => "h",
    now: () => 0,
  };
}

describe("dates", () => {
  it("accepts real calendar days only, in both formats", () => {
    expect(parseCalendarDate("29/02/2028")).toBe("2028-02-29");
    expect(parseCalendarDate("29/02/2027")).toBeNull();
    expect(parseCalendarDate("2027-13-01")).toBeNull();
    expect(parseBirthDate("30/09/2026", TODAY)).toBeNull();
    expect(parseBirthDate("31/12/1899", TODAY)).toBeNull();
    expect(addYears("2028-02-29", 1)).toBe("2029-03-01");
  });
});

describe("member input (US3.1 / US3.2)", () => {
  it("normalizes a student: collapsed name, CPF digits, ISO dates, lower-cased email, E.164 phone, blanks to null", () => {
    expect(memberInput(TODAY).parse(student)).toMatchObject({
      kind: "student", fullName: "Ana Beatriz Souza", cpf: "52998224725", birthDate: "2008-03-14", email: "ana@mail.com",
      phone: "+5515998765432", enrollmentCode: null, course: "Engenharia", classGroup: null, validUntil: "2027-12-31",
    });
  });

  it("rejects an invalid CPF, a future birth date and a card born expired or valid for over 10 years", () => {
    const fields = (raw: object) => {
      const r = memberInput(TODAY).safeParse(raw);
      return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
    };
    expect(fields({ ...student, cpf: "111.111.111-11" })).toContain("cpf");
    expect(fields({ ...student, birthDate: "01/01/2030" })).toContain("birthDate");
    expect(fields({ ...student, validUntil: "29/09/2026" })).toContain("validUntil");
    expect(fields({ ...student, validUntil: "30/09/2036" })).toContain("validUntil");
    expect(fields({ ...student, fullName: "Al" })).toContain("fullName");
  });

  it("drops invisible control and format characters from names and free text (INPUT-6)", () => {
    const out = memberInput(TODAY).parse({ ...student, fullName: "Ana\u202e Beatriz\u200b\u0000 Souza\n", course: "Engen\u00adharia\t1" });
    expect(out).toMatchObject({ fullName: "Ana Beatriz Souza", course: "Engenharia 1" });
    expect(memberInput(TODAY).safeParse({ ...student, fullName: "\u200b\u200bAl\u202e" }).success).toBe(false);
  });

  it("an employee has no card expiry field at all (D48), and the kind is required", () => {
    const out = memberInput(TODAY).parse({ ...employee, validUntil: "31/12/2027" });
    expect(out).not.toHaveProperty("validUntil");
    expect(memberInput(TODAY).safeParse({ ...employee, kind: "dependent" }).success).toBe(false);
  });
});

describe("lifecycle", () => {
  it("closed links never reopen, and each kind closes its own way", () => {
    expect(canTransition("student", "suspended", "active")).toBe(true);
    expect(canTransition("student", "graduated", "active")).toBe(false);
    expect(canTransition("student", "active", "dismissed")).toBe(false);
    expect(canTransition("employee", "active", "graduated")).toBe(false);
    expect(canTransition("employee", "dismissed", "active")).toBe(false);
    expect(canTransition("employee", "active", "dismissed")).toBe(true);
  });
});

describe("createMember", () => {
  it("refuses a profile without a school before touching the store", async () => {
    const d = deps();
    expect(await createMember(d, NO_SCHOOL, student)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.store.schoolToday).not.toHaveBeenCalled();
  });

  it("refuses when the school is not managed by the actor (no calendar day visible)", async () => {
    const d = deps({ schoolToday: vi.fn(async () => null) });
    expect(await createMember(d, STAFF, student)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(d.store.insertMember).not.toHaveBeenCalled();
  });

  it("writes to the actor's school with the digest and the sealed CPF, never the plain one", async () => {
    const d = deps();
    expect(await createMember(d, STAFF, { ...student, schoolId: "99999999-9999-4999-8999-999999999999" })).toEqual({ success: true, data: { memberId: MEMBER } });
    const [schoolId, input, cpf] = vi.mocked(d.store.insertMember).mock.calls[0]!;
    expect(schoolId).toBe(SCHOOL);
    expect(input).not.toHaveProperty("schoolId");
    expect(cpf).toEqual({ digest: "d".repeat(64), sealed: "v1:k1:iv:body:tag" });
  });

  it("refuses a CPF that already holds a card of the other kind (D49), without writing", async () => {
    const d = deps({ holderByCpf: vi.fn(async () => ({ kind: "employee" as const })) });
    const result = await createMember(d, STAFF, student);
    expect(result).toMatchObject({ success: false, error: { code: "CONFLICT", fields: { cpf: [expect.stringContaining("funcionário")] } } });
    expect(d.store.insertMember).not.toHaveBeenCalled();
  });

  it("maps the DB plan cap and a lost unique race to user-facing errors", async () => {
    expect(await createMember(deps({ insertMember: vi.fn(async () => "member_limit" as const) }), STAFF, employee)).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
    const race = deps({ insertMember: vi.fn(async () => ({ conflicts: { email: ["em uso"] } })) });
    expect(await createMember(race, STAFF, employee)).toMatchObject({ error: { code: "CONFLICT", fields: { email: ["em uso"] } } });
  });
});

describe("changeMemberStatus", () => {
  const raw = { memberId: MEMBER, status: "suspended", reason: "Mensalidade em atraso" };

  it("needs a school, a known status and a reason", async () => {
    expect(await changeMemberStatus(deps(), NO_SCHOOL, raw)).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await changeMemberStatus(deps(), STAFF, { ...raw, status: "deleted" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await changeMemberStatus(deps(), STAFF, { ...raw, reason: " " })).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { reason: expect.any(Array) } } });
  });

  it("scopes the write to the actor's school and maps every store outcome", async () => {
    const d = deps();
    expect(await changeMemberStatus(d, STAFF, raw)).toEqual({ success: true, data: { status: "suspended" } });
    expect(vi.mocked(d.store.setStatus).mock.calls[0]!.slice(0, 4)).toEqual([SCHOOL, MEMBER, "suspended", "Mensalidade em atraso"]);
    expect(await changeMemberStatus(deps({ setStatus: vi.fn(async () => "not_found" as const) }), STAFF, raw)).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(await changeMemberStatus(deps({ setStatus: vi.fn(async () => "invalid_transition" as const) }), STAFF, raw)).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
    expect(await changeMemberStatus(deps({ setStatus: vi.fn(async () => "member_limit" as const) }), STAFF, raw)).toMatchObject({ error: { code: "PRECONDITION_FAILED" } });
    expect(await changeMemberStatus(deps({ setStatus: vi.fn(async () => "own_card" as const) }), STAFF, raw)).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});

describe("membershipErrorOf", () => {
  it("recognizes the cap trigger and the unique constraints, through Drizzle's wrapper", () => {
    expect(membershipErrorOf({ cause: { code: "P0001", hint: "member_limit_reached" } })).toBe("member_limit");
    expect(membershipErrorOf({ cause: { code: "23505", constraint_name: "members_school_cpf_key" } })).toEqual({ conflicts: { cpf: expect.any(Array) } });
    expect(membershipErrorOf({ code: "23505", constraint_name: "members_school_email_key" })).toEqual({ conflicts: { email: expect.any(Array) } });
    expect(membershipErrorOf({ code: "23505", constraint_name: "other" })).toBeNull();
    expect(membershipErrorOf(new Error("boom"))).toBeNull();
  });
});

describe("rate limits", () => {
  it("counts every write per account AND per school, and refuses before reading anything", async () => {
    const d = deps({}, { member_write: false });
    expect(await createMember(d, STAFF, student)).toMatchObject({ error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    expect(d.store.schoolToday).not.toHaveBeenCalled();
    expect(vi.mocked(d.limiter.hit).mock.calls[0]![0].map((c) => c.key)).toEqual([STAFF.accountId, SCHOOL]);
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.member_write", schoolId: SCHOOL }));
    expect(await changeMemberStatus(d, STAFF, { memberId: MEMBER, status: "suspended", reason: "Motivo" })).toMatchObject({ error: { code: "RATE_LIMITED" } });
  });

  it("a taken CPF spends the probe budget (fail closed); once spent, the answer is withheld", async () => {
    const taken = { holderByCpf: vi.fn(async () => ({ kind: "student" as const })) };
    const d = deps(taken);
    await createMember(d, STAFF, student);
    expect(vi.mocked(d.limiter.hit).mock.calls[1]).toEqual([expect.any(Array), { failClosed: true }]);
    const spent = await createMember(deps(taken, { cpf_probe: false }), STAFF, student);
    expect(spent).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(JSON.stringify(spent)).not.toContain("carteirinha de aluno");
  });

  it("a free CPF does not spend the probe budget", async () => {
    const d = deps();
    await createMember(d, STAFF, student);
    expect(vi.mocked(d.limiter.hit)).toHaveBeenCalledTimes(1);
  });

  it("CPF search is allowed only within the probe budget, and never without a school", async () => {
    expect(await authorizeCpfSearch(deps(), STAFF)).toBe(true);
    expect(await authorizeCpfSearch(deps({}, { cpf_probe: false }), STAFF)).toBe(false);
    expect(await authorizeCpfSearch(deps(), NO_SCHOOL)).toBe(false);
  });
});

describe("revealMemberCpf", () => {
  it("returns the formatted CPF of a card in the actor's school, through the audited store call", async () => {
    const d = deps();
    expect(await revealMemberCpf(d, STAFF, { memberId: MEMBER })).toEqual({ success: true, data: { cpf: "529.982.247-25" } });
    expect(vi.mocked(d.store.revealCpf).mock.calls[0]!.slice(0, 2)).toEqual([SCHOOL, MEMBER]);
    expect(vi.mocked(d.limiter.hit).mock.calls[0]![1]).toEqual({ failClosed: true });
  });

  it("refuses without a school, over the limit, for a bad id, and for a card it cannot see", async () => {
    expect(await revealMemberCpf(deps(), NO_SCHOOL, { memberId: MEMBER })).toMatchObject({ error: { code: "FORBIDDEN" } });
    const limited = deps({}, { cpf_reveal: false });
    expect(await revealMemberCpf(limited, STAFF, { memberId: MEMBER })).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(limited.store.revealCpf).not.toHaveBeenCalled();
    expect(await revealMemberCpf(deps(), STAFF, { memberId: "x" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await revealMemberCpf(deps({ revealCpf: vi.fn(async () => null) }), STAFF, { memberId: MEMBER })).toMatchObject({ error: { code: "NOT_FOUND" } });
  });
});

describe("revealMemberEmail", () => {
  it("returns the login e-mail of a card in the actor's school, through the audited store call", async () => {
    const d = deps();
    expect(await revealMemberEmail(d, STAFF, { memberId: MEMBER })).toEqual({ success: true, data: { email: "ana.souza@mail.com" } });
    expect(vi.mocked(d.store.revealEmail).mock.calls[0]!.slice(0, 2)).toEqual([SCHOOL, MEMBER]);
    expect(vi.mocked(d.limiter.hit).mock.calls[0]![1]).toEqual({ failClosed: true });
    expect(vi.mocked(d.limiter.hit).mock.calls[0]![0].map((c) => c.rule.bucket)).toEqual(["email_reveal.account", "email_reveal.school"]);
  });

  it("refuses without a school, over the limit, for a bad id, and for a card without an account or another school's", async () => {
    expect(await revealMemberEmail(deps(), NO_SCHOOL, { memberId: MEMBER })).toMatchObject({ error: { code: "FORBIDDEN" } });
    const limited = deps({}, { email_reveal: false });
    expect(await revealMemberEmail(limited, STAFF, { memberId: MEMBER })).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(limited.store.revealEmail).not.toHaveBeenCalled();
    expect(await revealMemberEmail(deps(), STAFF, { memberId: "x" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await revealMemberEmail(deps({ revealEmail: vi.fn(async () => null) }), STAFF, { memberId: MEMBER })).toMatchObject({ error: { code: "NOT_FOUND" } });
  });
});
