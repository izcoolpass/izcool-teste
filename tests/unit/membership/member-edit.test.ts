import { describe, expect, it, vi } from "vitest";
import type { Cpf } from "@/shared/domain/cpf";
import type { RateCheck } from "@/modules/security";
import type { EditDecision, MemberEditDeps, StoredMember } from "@/modules/membership/application/edit-ports";
import { adminEditMember, editMember } from "@/modules/membership/application/member-edit";
import {
  actorLabel, LOCKED_MESSAGE, memberEditInput, planMemberEdit, toEditEntry, type EditableMember, type MemberEditPatch,
} from "@/modules/membership/domain/member-edit";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const ADMIN = { accountId: "99999999-9999-4999-8999-999999999999", requestIp: null, isSuperAdmin: true };
const TODAY = "2026-11-23";
const asCpf = (v: string) => v as Cpf;
const digest = (cpf: string) => `digest-${cpf}`;

const student: EditableMember = {
  kind: "student", activated: false, fullName: "Ana Souza", cpfDigest: "digest-52998224725", cpfMasked: "***.982.247-**", birthDate: "2008-03-05",
  email: "ana@exemplo.com", phone: "+5511987654321", validUntil: "2026-12-31", enrollmentCode: "A1", course: "Inglês", classGroup: "4B", jobTitle: null, department: null,
};
const employee: EditableMember = { ...student, kind: "employee", validUntil: null, enrollmentCode: null, course: null, classGroup: null, jobTitle: "Professora", department: "Idiomas" };

const patch = (over: Partial<MemberEditPatch> = {}): MemberEditPatch => ({ memberId: MEMBER, kind: "student", reason: "", ...over });
const plan = (current: EditableMember, p: MemberEditPatch, mode: "school" | "admin" = "school") => planMemberEdit(current, p, { mode, today: TODAY, digest });

describe("memberEditInput (the posted form)", () => {
  const parse = (raw: Record<string, string>) => memberEditInput(TODAY).safeParse({ memberId: MEMBER, kind: "student", ...raw });

  it("treats absent keys as no change, a blank CPF as keep, and blank text as a clear", () => {
    const out = parse({ cpf: "", email: "", classGroup: "  ", validUntil: "" });
    expect(out.success && out.data).toMatchObject({ cpf: undefined, email: null, classGroup: null, validUntil: null });
    expect(out.success && out.data.fullName).toBeUndefined();
    expect(out.success && out.data.birthDate).toBeUndefined();
  });

  it("normalizes the values like registration does", () => {
    const out = parse({ fullName: "  Ana   Souza ", cpf: "529.982.247-25", birthDate: "05/03/2008", phone: "(11) 98765-4321", validUntil: "31/12/2026" });
    expect(out.success && out.data).toMatchObject({ fullName: "Ana Souza", cpf: "52998224725", birthDate: "2008-03-05", phone: "+5511987654321", validUntil: "2026-12-31" });
  });

  it("refuses a bad CPF, a future birth date, a short name, a bad e-mail and an invalid validity day", () => {
    for (const raw of [{ cpf: "111.111.111-11" }, { birthDate: "05/03/2030" }, { fullName: "Al" }, { email: "nao-e-email" }, { validUntil: "31/02/2027" }, { reason: "x".repeat(501) }] as Array<Record<string, string>>) {
      expect(parse(raw).success).toBe(false);
    }
  });
});

describe("planMemberEdit", () => {
  it("writes and audits only what changed; personal fields go to the audit only as 'changed'", () => {
    const out = plan(student, patch({ fullName: "Ana Souza", classGroup: "5A", cpf: asCpf("52998224725"), phone: "+5511900000000" }));
    expect(out).toMatchObject({ ok: true, changes: { classGroup: "5A", phone: "+5511900000000" } });
    if (!out.ok) return;
    expect(Object.keys(out.changes).sort()).toEqual(["classGroup", "phone"]);
    expect(out.before).toEqual({ class_group: "4B", phone: null });
    expect(out.after).toEqual({ class_group: "5A", phone: "changed" });
  });

  it("a new CPF is detected by its digest and never reaches the audit, not even masked", () => {
    const out = plan(student, patch({ cpf: asCpf("11144477735") }));
    if (!out.ok) throw new Error("expected a plan");
    expect(out.changes.cpf).toBe("11144477735");
    expect(out.before).toEqual({ cpf: null });
    expect(out.after).toEqual({ cpf: "changed" });
    expect(JSON.stringify({ before: out.before, after: out.after })).not.toMatch(/\d{3}/);
  });

  it("nothing changed is its own answer", () => {
    expect(plan(student, patch({ fullName: "Ana Souza", cpf: asCpf("52998224725"), classGroup: "4B", validUntil: "2026-12-31" }))).toEqual({ ok: false, reason: "nothing_changed" });
    expect(plan(student, patch())).toEqual({ ok: false, reason: "nothing_changed" });
  });

  it("school staff cannot change name, CPF, birth date or e-mail once the person has an account", () => {
    const active = { ...student, activated: true };
    const out = plan(active, patch({ fullName: "Ana Maria Souza", cpf: asCpf("11144477735"), birthDate: "2008-03-06", email: "outro@exemplo.com" }));
    expect(out).toMatchObject({ ok: false, reason: "locked", fields: { fullName: [LOCKED_MESSAGE], cpf: [LOCKED_MESSAGE], birthDate: [LOCKED_MESSAGE], email: [expect.any(String)] } });
    // The same values untouched, or only free fields, still go through.
    expect(plan(active, patch({ fullName: "Ana Souza", birthDate: "2008-03-05", classGroup: "5A" }))).toMatchObject({ ok: true });
  });

  it("the super admin edits everything after activation", () => {
    const active = { ...student, activated: true };
    const out = plan(active, patch({ fullName: "Ana Maria Souza", cpf: asCpf("11144477735"), birthDate: "2008-03-06", email: "outro@exemplo.com" }), "admin");
    expect(out).toMatchObject({ ok: true, changes: { fullName: "Ana Maria Souza", cpf: "11144477735", birthDate: "2008-03-06", email: "outro@exemplo.com" } });
    if (out.ok) expect(out.after).toEqual({ full_name: "changed", cpf: "changed", birth_date: "changed", email: "changed" });
  });

  it("validity follows the registration rule only when it is the field being changed", () => {
    const expired = { ...student, validUntil: "2026-01-01" };
    expect(plan(expired, patch({ classGroup: "5A", validUntil: "2026-01-01" }))).toMatchObject({ ok: true });
    expect(plan(student, patch({ validUntil: "2026-11-23" }))).toMatchObject({ ok: false, reason: "invalid", fields: { validUntil: [expect.any(String)] } });
    expect(plan(student, patch({ validUntil: "2037-01-01" }))).toMatchObject({ ok: false, reason: "invalid" });
    expect(plan(student, patch({ validUntil: "2027-12-31" }))).toMatchObject({ ok: true, changes: { validUntil: "2027-12-31" } });
    // D138: a student's validity can be changed but never cleared.
    expect(plan(student, patch({ validUntil: null }))).toMatchObject({ ok: false, reason: "invalid", fields: { validUntil: [expect.stringContaining("obrigatória")] } });
    // A legacy card without validity is not blocked while the field is left alone.
    expect(plan({ ...student, validUntil: null }, patch({ classGroup: "5A", validUntil: null }))).toMatchObject({ ok: true, changes: { classGroup: "5A" } });
    // Support may record an expired card.
    expect(plan(student, patch({ validUntil: "2026-06-01" }), "admin")).toMatchObject({ ok: true });
  });

  it("an employee has job title and department; student fields sent with it are ignored", () => {
    const out = plan(employee, patch({ kind: "employee", jobTitle: "Coordenadora", classGroup: "5A", validUntil: "2027-12-31" }));
    expect(out).toMatchObject({ ok: true, changes: { jobTitle: "Coordenadora" } });
    if (out.ok) expect(Object.keys(out.changes)).toEqual(["jobTitle"]);
  });
});

describe("masks and the history card", () => {
  it("names the author by role, and the platform as support", () => {
    expect(actorLabel("school_admin", "Fulana")).toBe("Coordenação: Fulana");
    expect(actorLabel("school_staff", "Beltrano")).toBe("Secretaria: Beltrano");
    expect(actorLabel("super_admin", "Qualquer")).toBe("Izcool pass (suporte)");
    expect(actorLabel(null, null)).toBe("Pessoa removida");
    expect(actorLabel(null, "Sicrana")).toBe("Sicrana");
  });

  it("reads an audit row as old → new (validade as dd/mm/aaaa, empty as vazio), personal fields as 'alterado', unknown keys skipped", () => {
    const entry = toEditEntry({
      id: "e1", at: "2026-11-23 10:00:00+00", action: "support.member_update", actorName: "Equipe", actorRole: "super_admin",
      before: { birth_date: null, valid_until: "2026-12-31", class_group: null, secret: "x" }, after: { birth_date: "changed", valid_until: "2027-12-31", class_group: "5A", secret: "y" }, reason: "Documento conferido",
    });
    expect(entry).toMatchObject({ via: "support", author: "Izcool pass (suporte)", reason: "Documento conferido" });
    expect(entry.changes).toEqual([
      { label: "Data de nascimento", before: null, after: "alterado" },
      { label: "Validade", before: "31/12/2026", after: "31/12/2027" },
      { label: "Turma", before: "vazio", after: "5A" },
    ]);
  });

  it("an approved correction request shows which field it fixed", () => {
    const entry = toEditEntry({ id: "e2", at: "2026-11-23 10:00:00+00", action: "member.change_request", actorName: "Fulana", actorRole: "school_admin", before: null, after: { request_id: "r", field: "birth_date", status: "approved" }, reason: null });
    expect(entry).toMatchObject({ via: "request", requestField: "Data de nascimento", author: "Coordenação: Fulana", changes: [] });
  });
});

function deps(outcome: unknown = { changed: ["class_group"] }, exhausted: string[] = []) {
  const decisions: EditDecision[] = [];
  const edits = {
    edit: vi.fn(async (_req: unknown, decide: (s: StoredMember) => EditDecision) => {
      const { cpfMasked: _unused, ...rest } = student;
      void _unused;
      decisions.push(decide({ ...rest, cpfSealed: "sealed", own: false }));
      return outcome;
    }),
  };
  const d = {
    store: { schoolToday: vi.fn(async () => TODAY), holderByCpf: vi.fn(), insertMember: vi.fn(), setStatus: vi.fn(), revealCpf: vi.fn(), revealEmail: vi.fn() },
    cpf: { digest, seal: vi.fn((c: string) => `sealed-${c}`), open: vi.fn(() => "52998224725") },
    limiter: { hit: vi.fn(async (checks: readonly RateCheck[]) => ({ allowed: !checks.some((c) => exhausted.includes(c.rule.bucket.split(".")[0]!)), retryAfterSeconds: 60 })) },
    events: { record: vi.fn(async () => undefined) },
    edits,
  } as unknown as MemberEditDeps;
  return { d, edits, decisions };
}

const form = (over: Record<string, string> = {}) => ({ memberId: MEMBER, kind: "student", classGroup: "5A", ...over });

describe("editMember (school staff)", () => {
  it("validates, then runs one store call scoped to the actor's school with the decision built inside it", async () => {
    const { d, edits, decisions } = deps();
    expect(await editMember(d, STAFF, form({ cpf: "111.444.777-35" }))).toEqual({ success: true, data: { changed: ["class_group"] } });
    expect(edits.edit).toHaveBeenCalledWith({ schoolId: SCHOOL, memberId: MEMBER, kind: "student", mode: "school", reason: null }, expect.any(Function), STAFF);
    expect(decisions[0]).toMatchObject({ ok: true, cpf: { digest: "digest-11144477735", sealed: "sealed-11144477735" } });
  });

  it("refuses a profile with no school, a bad id and a throttled actor, without touching the store", async () => {
    const { d, edits } = deps();
    expect(await editMember(d, { ...STAFF, schoolId: null }, form())).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await editMember(d, STAFF, form({ memberId: "x" }))).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    const limited = deps({}, ["member_write"]);
    expect(await editMember(limited.d, STAFF, form())).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(edits.edit).not.toHaveBeenCalled();
    expect(limited.edits.edit).not.toHaveBeenCalled();
  });

  it("explains each outcome with a typed error", async () => {
    expect(await editMember(deps("not_found").d, STAFF, form())).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(await editMember(deps("own_card").d, STAFF, form())).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await editMember(deps({ refusal: { reason: "nothing_changed" } }).d, STAFF, form())).toEqual({
      success: false, error: { code: "PRECONDITION_FAILED", message: "Nada mudou." },
    });
    expect(await editMember(deps({ refusal: { reason: "locked", fields: { cpf: [LOCKED_MESSAGE] } } }).d, STAFF, form())).toMatchObject({
      error: { code: "PRECONDITION_FAILED", message: LOCKED_MESSAGE, fields: { cpf: [LOCKED_MESSAGE] } },
    });
    expect(await editMember(deps({ refusal: { reason: "invalid", fields: { validUntil: ["x"] } } }).d, STAFF, form())).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { validUntil: ["x"] } } });
  });

  it("a CPF already in the school is a field error and spends the probe budget (fail closed)", async () => {
    const taken = deps({ conflicts: { cpf: ["Este CPF já tem carteirinha nesta escola."] } });
    expect(await editMember(taken.d, STAFF, form({ cpf: "111.444.777-35" }))).toMatchObject({ error: { code: "CONFLICT", fields: { cpf: [expect.any(String)] } } });
    expect(taken.d.limiter.hit).toHaveBeenLastCalledWith(expect.anything(), { failClosed: true });
    const probed = deps({ conflicts: { cpf: ["x"] } }, ["cpf_probe"]);
    expect(await editMember(probed.d, STAFF, form({ cpf: "111.444.777-35" }))).toMatchObject({ error: { code: "RATE_LIMITED" } });
  });
});

describe("adminEditMember (super admin)", () => {
  it("needs the super admin and a reason of at least 10 characters", async () => {
    const { d, edits } = deps();
    expect(await adminEditMember(d, { ...ADMIN, isSuperAdmin: false }, SCHOOL, form({ reason: "Documento conferido" }))).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await adminEditMember(d, ADMIN, SCHOOL, form({ reason: "curto" }))).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { reason: [expect.any(String)] } } });
    expect(await adminEditMember(d, ADMIN, SCHOOL, form())).toMatchObject({ error: { fields: { reason: [expect.any(String)] } } });
    expect(await adminEditMember(d, ADMIN, "not-a-uuid", form({ reason: "Documento conferido" }))).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(edits.edit).not.toHaveBeenCalled();
  });

  it("edits a member of the school in the route, in admin mode, with the reason", async () => {
    const { d, edits } = deps();
    expect(await adminEditMember(d, ADMIN, SCHOOL, form({ reason: " Documento conferido pela secretaria " }))).toMatchObject({ success: true });
    expect(edits.edit).toHaveBeenCalledWith({ schoolId: SCHOOL, memberId: MEMBER, kind: "student", mode: "admin", reason: "Documento conferido pela secretaria" }, expect.any(Function), ADMIN);
  });
});
