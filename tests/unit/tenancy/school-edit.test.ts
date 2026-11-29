import { describe, expect, it } from "vitest";
import type { SchoolEditDeps } from "@/modules/tenancy/application/edit-ports";
import { adminEditSchool } from "@/modules/tenancy/application/school-edit";
import { planSchoolEdit, schoolEditInput, toSchoolEditEntry, type EditableSchool, type SchoolEditFacts } from "@/modules/tenancy/domain/school-edit";

const ID = "22222222-2222-4222-8222-222222222222";
const NETWORK = "33333333-3333-4333-8333-333333333333";
const current: EditableSchool = { kind: "school", name: "Colégio Pioneiro", city: "Recife", state: "PE", planId: "essencial", networkId: null, whatsapp: null, memberLimit: 200, slug: "pioneiro", memberCodePrefix: "CP" };
const facts: SchoolEditFacts = { activeMembers: 40, totalMembers: 50, planNames: { essencial: "Essencial", pro: "Pro" }, networkNames: { [NETWORK]: "Rede Azul" } };
const form = { schoolId: ID, name: "Colégio Pioneiro", city: "Recife", state: "PE", planId: "essencial", networkId: "", whatsapp: "", memberLimit: "200", reason: "Ajuste do contrato" };
const patch = (over: Record<string, string> = {}) => schoolEditInput.parse({ ...form, ...over });

describe("planSchoolEdit", () => {
  it("nothing changed", () => {
    expect(planSchoolEdit(current, patch(), facts)).toEqual({ ok: false, reason: "nothing_changed" });
  });

  it("writes only what changed; plan and network are audited by name, the phone only as changed", () => {
    const plan = planSchoolEdit(current, patch({ planId: "pro", memberLimit: "500", networkId: NETWORK, whatsapp: "(81) 98765-4321" }), facts);
    if (!plan.ok) throw new Error("expected a plan");
    expect(Object.keys(plan.changes).sort()).toEqual(["memberLimit", "networkId", "planId", "whatsapp"]);
    expect(plan.before).toMatchObject({ plan: "Essencial", member_limit: "200", network: null, whatsapp: null });
    expect(plan.after).toMatchObject({ plan: "Pro", member_limit: "500", network: "Rede Azul", whatsapp: "changed" });
    expect(JSON.stringify([plan.before, plan.after])).not.toContain("98765");
  });

  it("the limit cannot drop below the active members", () => {
    expect(planSchoolEdit(current, patch({ memberLimit: "39" }), facts)).toMatchObject({ ok: false, reason: "invalid", fields: { memberLimit: [expect.stringContaining("40")] } });
    expect(planSchoolEdit(current, patch({ memberLimit: "40" }), facts)).toMatchObject({ ok: true });
  });

  it("slug and prefix are locked once the school has members", () => {
    const edit = patch({ slug: "novo", memberCodePrefix: "NP" });
    expect(planSchoolEdit(current, edit, facts)).toMatchObject({ ok: false, fields: { slug: [expect.any(String)], memberCodePrefix: [expect.any(String)] } });
    expect(planSchoolEdit(current, edit, { ...facts, totalMembers: 0 })).toMatchObject({ ok: true, changes: { slug: "novo", memberCodePrefix: "NP" } });
  });

  it("an absent slug or prefix (read-only on the form) means no change", () => {
    expect(planSchoolEdit(current, patch({ name: "Novo Nome" }), facts)).toMatchObject({ ok: true, changes: { name: "Novo Nome" } });
  });

  it("unknown plan and network are field errors", () => {
    expect(planSchoolEdit(current, patch({ planId: "ghost" }), facts)).toMatchObject({ fields: { planId: [expect.any(String)] } });
    expect(planSchoolEdit(current, patch({ networkId: "44444444-4444-4444-8444-444444444444" }), facts)).toMatchObject({ fields: { networkId: [expect.any(String)] } });
  });
});

describe("schoolEditInput", () => {
  it("requires a reason of 10 to 500 characters and a whole member limit", () => {
    expect(schoolEditInput.safeParse({ ...form, reason: "curto" }).success).toBe(false);
    expect(schoolEditInput.safeParse({ ...form, reason: "x".repeat(501) }).success).toBe(false);
    expect(schoolEditInput.safeParse({ ...form, memberLimit: "12,5" }).success).toBe(false);
    expect(schoolEditInput.safeParse({ ...form, memberLimit: "0" }).success).toBe(false);
  });
});

describe("adminEditSchool", () => {
  const actor = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, isSuperAdmin: true };
  const deps = (outcome: Awaited<ReturnType<SchoolEditDeps["edits"]["edit"]>>): SchoolEditDeps => ({
    edits: { edit: async (_r, decide) => (typeof outcome === "string" ? outcome : (decide(current, facts), outcome)), view: async () => null, history: async () => [] },
  });

  it("only the super admin", async () => {
    expect(await adminEditSchool(deps({ changed: [] }), { ...actor, isSuperAdmin: false }, form)).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });

  it("a missing reason is a field error before any write", async () => {
    expect(await adminEditSchool(deps({ changed: [] }), actor, { ...form, reason: "" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { reason: [expect.any(String)] } } });
  });

  it("maps the answers of the store", async () => {
    expect(await adminEditSchool(deps({ refusal: { ok: false, reason: "nothing_changed" } }), actor, form)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: "Nada mudou." } });
    expect(await adminEditSchool(deps({ conflicts: { slug: ["x"] } }), actor, form)).toMatchObject({ success: false, error: { code: "CONFLICT", fields: { slug: ["x"] } } });
    expect(await adminEditSchool(deps("not_found"), actor, form)).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(await adminEditSchool(deps({ changed: ["name"] }), actor, form)).toEqual({ success: true, data: { changed: ["name"] } });
  });
});

describe("toSchoolEditEntry", () => {
  it("reads a support edit and a status change; unknown keys are skipped, the phone shows only as changed", () => {
    const edit = toSchoolEditEntry({
      id: "e1", at: "2026-11-23 10:00:00+00", action: "support.school_update", actorName: "Equipe", reason: "Contrato",
      before: { plan: "Essencial", whatsapp: null, network: null, secret: "x" }, after: { plan: "Pro", whatsapp: "changed", network: "Rede Azul", secret: "y" },
    });
    expect(edit.title).toBe("Dados da instituição editados");
    expect(edit.author).toBe("Suporte: Equipe");
    expect(edit.changes).toEqual([
      { label: "Plano", before: "Essencial", after: "Pro" },
      { label: "WhatsApp da secretaria", before: null, after: "alterado" },
      { label: "Rede", before: "Independente", after: "Rede Azul" },
    ]);
    const status = toSchoolEditEntry({ id: "e2", at: "2026-11-23 11:00:00+00", action: "school.status", actorName: null, reason: "Atraso", before: { status: "active" }, after: { status: "suspended" } });
    expect(status.changes).toEqual([{ label: "Situação", before: "Ativa", after: "Suspensa" }]);
    expect(status.author).toBe("Suporte: pessoa removida");
  });
});

describe("client kind in the support edit (D143)", () => {
  it("changes the kind only when the form sends it, and audits it", () => {
    expect(planSchoolEdit(current, patch(), facts)).toEqual({ ok: false, reason: "nothing_changed" });
    const plan = planSchoolEdit(current, patch({ kind: "company" }), facts);
    expect(plan).toMatchObject({ ok: true, changes: { kind: "company" }, before: { kind: "school" }, after: { kind: "company" } });
  });
});
