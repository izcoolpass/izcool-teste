import { describe, expect, it, vi } from "vitest";
import { changePartnerStatus, type PartnerStatusStore } from "@/modules/partners/application/admin-status";
import type { PartnerStatus } from "@/modules/partners/domain/partner-status";
import type { TenancyDeps } from "@/modules/tenancy/application/ports";
import { changeSchoolStatus, correctCoordinatorEmail, createSchool, resendCoordinatorInvite } from "@/modules/tenancy/application/schools";
import { createSchoolInput, slugify, suggestPrefix } from "@/modules/tenancy/domain/school";
import { likePattern } from "@/modules/tenancy/infrastructure/admin-queries";
import { maskEmail } from "@/modules/tenancy/infrastructure/school-sql";

const SUPER = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, isSuperAdmin: true };
const NOT_SUPER = { ...SUPER, isSuperAdmin: false };
const SCHOOL = "22222222-2222-4222-8222-222222222222";
const NEW_USER = "33333333-3333-4333-8333-333333333333";

const valid = {
  name: "Colégio Pioneiro — Centro", slug: "colegio-pioneiro", memberCodePrefix: "cp", planId: "essencial",
  city: "Sorocaba", state: "SP", networkId: "", whatsapp: "(15) 99876-5432", coordinatorName: "Mariana Barreto", coordinatorEmail: " Mariana@KNN.edu.br ",
};

function deps(overrides: Partial<TenancyDeps["store"]> = {}, ensureUser: string | null = NEW_USER) {
  const d: TenancyDeps = {
    store: {
      findConflicts: vi.fn(async () => ({})),
      accountByEmail: vi.fn(async () => null),
      createSchool: vi.fn(async () => ({ schoolId: SCHOOL })),
      setSchoolStatus: vi.fn(async () => "ok" as const),
      requeueInvite: vi.fn(async () => "queued" as const),
      invitedCoordinator: vi.fn(async () => ({ email: "pedagogico@knn.com" })),
      replaceCoordinatorEmail: vi.fn(async () => "ok" as const),
      ...overrides,
    },
    authUsers: { ensureUser: vi.fn(async () => ensureUser), changeEmail: vi.fn(async () => "ok" as const) },
    outbox: { deliverSoon: vi.fn() },
  };
  return d;
}

describe("school domain", () => {
  it("derives a DB-valid slug and a card prefix from the name", () => {
    expect(slugify("Colégio São João — Centro!")).toBe("colegio-sao-joao-centro");
    expect(slugify("  ---  ")).toBe("");
    expect(suggestPrefix("Colégio Pioneiro")).toBe("CP");
    expect(suggestPrefix("KNN")).toBe("KNN");
  });

  it("normalizes the form: prefix upper-cased, email lower-cased, phone to E.164, blanks to null", () => {
    const out = createSchoolInput.parse(valid);
    expect(out).toMatchObject({ memberCodePrefix: "CP", coordinatorEmail: "mariana@knn.edu.br", whatsapp: "+5515998765432", networkId: null, state: "SP" });
    expect(createSchoolInput.safeParse({ ...valid, slug: "Com Espaço" }).success).toBe(false);
    expect(createSchoolInput.safeParse({ ...valid, memberCodePrefix: "A" }).success).toBe(false);
    expect(createSchoolInput.safeParse({ ...valid, state: "XX" }).success).toBe(false);
  });

  it("escapes LIKE wildcards typed by the user", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("createSchool (US1.1)", () => {
  it("is super-admin only", async () => {
    const d = deps();
    expect((await createSchool(d, NOT_SUPER, valid)).success).toBe(false);
    expect(d.store.createSchool).not.toHaveBeenCalled();
  });

  it("reports taken slug/prefix as field errors before writing", async () => {
    const d = deps({ findConflicts: async () => ({ slug: ["x"] }) });
    const r = await createSchool(d, SUPER, valid);
    expect(r.success ? null : r.error).toMatchObject({ code: "CONFLICT", fields: { slug: ["x"] } });
    expect(d.authUsers.ensureUser).not.toHaveBeenCalled();
  });

  it("new coordinator: unconfirmed Auth user, new account, invite queued and kicked after commit", async () => {
    const d = deps();
    expect(await createSchool(d, SUPER, valid)).toEqual({ success: true, data: { schoolId: SCHOOL } });
    expect(d.authUsers.ensureUser).toHaveBeenCalledWith("mariana@knn.edu.br", "Mariana Barreto");
    expect(d.store.createSchool).toHaveBeenCalledWith(expect.objectContaining({ slug: "colegio-pioneiro" }), { accountId: NEW_USER, isNew: true, needsInvite: true }, SUPER);
    expect(d.outbox.deliverSoon).toHaveBeenCalledOnce();
  });

  it("an active account just gets the new role (no invite); a suspended one is refused", async () => {
    const active = deps({ accountByEmail: async () => ({ id: NEW_USER, status: "active" }) });
    await createSchool(active, SUPER, valid);
    expect(active.authUsers.ensureUser).not.toHaveBeenCalled();
    expect(active.store.createSchool).toHaveBeenCalledWith(expect.anything(), { accountId: NEW_USER, isNew: false, needsInvite: false }, SUPER);

    const suspended = deps({ accountByEmail: async () => ({ id: NEW_USER, status: "suspended" }) });
    const r = await createSchool(suspended, SUPER, valid);
    expect(r.success ? null : r.error.fields?.coordinatorEmail).toBeDefined();
    expect(suspended.store.createSchool).not.toHaveBeenCalled();
  });

  it("maps a lost unique race to the same field errors and sends nothing", async () => {
    const d = deps({ createSchool: async () => ({ conflicts: { memberCodePrefix: ["x"] } }) });
    const r = await createSchool(d, SUPER, valid);
    expect(r.success ? null : r.error.code).toBe("CONFLICT");
    expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
  });
});

describe("school status and invites", () => {
  it("requires a reason and reports invalid transitions", async () => {
    const d = deps({ setSchoolStatus: async () => "invalid_transition" });
    expect((await changeSchoolStatus(d, SUPER, { schoolId: SCHOOL, status: "active", reason: "" })).success).toBe(false);
    const r = await changeSchoolStatus(d, SUPER, { schoolId: SCHOOL, status: "active", reason: "Contrato assinado" });
    expect(r.success ? null : r.error.code).toBe("PRECONDITION_FAILED");
  });

  it("re-sends only to still-invited coordinators", async () => {
    const d = deps({ requeueInvite: async () => "not_invited" });
    const r = await resendCoordinatorInvite(d, SUPER, { schoolId: SCHOOL, accountId: NEW_USER });
    expect(r.success ? null : r.error.code).toBe("PRECONDITION_FAILED");
    expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
  });
});

describe("correctCoordinatorEmail (D113)", () => {
  const input = { schoolId: SCHOOL, accountId: NEW_USER, email: " Pedagogico@KNNPiresdoRio.com " };
  const code = (r: Awaited<ReturnType<typeof correctCoordinatorEmail>>) => (r.success ? null : r.error.code);

  it("moves Auth, then the account, and queues a new invite (email normalized)", async () => {
    const d = deps();
    expect(await correctCoordinatorEmail(d, SUPER, input)).toEqual({ success: true, data: { queued: true } });
    expect(d.authUsers.changeEmail).toHaveBeenCalledWith(NEW_USER, "pedagogico@knnpiresdorio.com");
    expect(d.store.replaceCoordinatorEmail).toHaveBeenCalledWith(SCHOOL, NEW_USER, "pedagogico@knnpiresdorio.com", SUPER);
    expect(d.outbox.deliverSoon).toHaveBeenCalledTimes(1);
  });

  it("is for super admins only and validates the email", async () => {
    expect(code(await correctCoordinatorEmail(deps(), NOT_SUPER, input))).toBe("FORBIDDEN");
    expect(code(await correctCoordinatorEmail(deps(), SUPER, { ...input, email: "sem-arroba" }))).toBe("VALIDATION_FAILED");
    expect(code(await correctCoordinatorEmail(deps(), SUPER, { ...input, accountId: "x" }))).toBe("VALIDATION_FAILED");
  });

  it("refuses activated, shared and unchanged targets without touching Auth", async () => {
    for (const [store, expected] of [
      [{ invitedCoordinator: async () => "not_invited" as const }, "PRECONDITION_FAILED"],
      [{ invitedCoordinator: async () => "shared" as const }, "PRECONDITION_FAILED"],
      [{ invitedCoordinator: async () => ({ email: "pedagogico@knnpiresdorio.com" }) }, "VALIDATION_FAILED"],
      [{ accountByEmail: async () => ({ id: SCHOOL, status: "active" as const }) }, "CONFLICT"],
    ] as const) {
      const d = deps(store);
      expect(code(await correctCoordinatorEmail(d, SUPER, input))).toBe(expected);
      expect(d.authUsers.changeEmail).not.toHaveBeenCalled();
      expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
    }
  });

  it("maps Auth and race failures and queues nothing", async () => {
    const taken = deps();
    vi.mocked(taken.authUsers.changeEmail).mockResolvedValueOnce("taken");
    expect(code(await correctCoordinatorEmail(taken, SUPER, input))).toBe("CONFLICT");
    const down = deps();
    vi.mocked(down.authUsers.changeEmail).mockResolvedValueOnce("error");
    expect(code(await correctCoordinatorEmail(down, SUPER, input))).toBe("UNAVAILABLE");
    expect(down.store.replaceCoordinatorEmail).not.toHaveBeenCalled();
    const race = deps({ replaceCoordinatorEmail: async () => "taken" });
    expect(code(await correctCoordinatorEmail(race, SUPER, input))).toBe("CONFLICT");
    expect(race.outbox.deliverSoon).not.toHaveBeenCalled();
  });

  it("answers an address Auth rejects on the e-mail field", async () => {
    const d = deps();
    vi.mocked(d.authUsers.changeEmail).mockResolvedValueOnce("invalid");
    const result = await correctCoordinatorEmail(d, SUPER, input);
    expect(code(result)).toBe("VALIDATION_FAILED");
    expect(result.success ? null : result.error.fields).toEqual({ email: ["Informe um e-mail válido."] });
    expect(d.store.replaceCoordinatorEmail).not.toHaveBeenCalled();
  });

  it("puts Auth back to the old e-mail when the app refuses after Auth moved", async () => {
    for (const refusal of ["taken", "not_invited"] as const) {
      const d = deps({ replaceCoordinatorEmail: async () => refusal });
      await correctCoordinatorEmail(d, SUPER, input);
      expect(vi.mocked(d.authUsers.changeEmail).mock.calls).toEqual([
        [NEW_USER, "pedagogico@knnpiresdorio.com"],
        [NEW_USER, "pedagogico@knn.com"],
      ]);
      expect(d.outbox.deliverSoon).not.toHaveBeenCalled();
    }
  });

  it("puts Auth back and rethrows when the transaction throws", async () => {
    const boom = new Error("db down");
    const d = deps({ replaceCoordinatorEmail: async () => { throw boom; } });
    await expect(correctCoordinatorEmail(d, SUPER, input)).rejects.toBe(boom);
    expect(vi.mocked(d.authUsers.changeEmail).mock.calls.at(-1)).toEqual([NEW_USER, "pedagogico@knn.com"]);
  });

  it("still reports the original refusal when the revert itself fails", async () => {
    const d = deps({ replaceCoordinatorEmail: async () => "taken" });
    vi.mocked(d.authUsers.changeEmail).mockResolvedValueOnce("ok").mockRejectedValueOnce(new Error("auth down"));
    expect(code(await correctCoordinatorEmail(d, SUPER, input))).toBe("CONFLICT");
  });

  it("masks emails for the audit trail", () => {
    expect(maskEmail("pedagogico.knnpiresdorio@gmail.com")).toBe("pe***@gmail.com");
  });
});

describe("partner status (US1.2)", () => {
  const store = (current: PartnerStatus): PartnerStatusStore => ({
    currentStatus: vi.fn(async () => current),
    setStatus: vi.fn(async () => "ok" as const),
  });

  it("only allows the admin transitions and needs a reason", async () => {
    const s = store("active");
    const id = "44444444-4444-4444-8444-444444444444";
    expect((await changePartnerStatus(s, SUPER, { partnerId: id, status: "pending", reason: "Motivo válido" })).success).toBe(false);
    expect((await changePartnerStatus(s, SUPER, { partnerId: id, status: "paused", reason: "" })).success).toBe(false);
    expect((await changePartnerStatus(s, NOT_SUPER, { partnerId: id, status: "paused", reason: "Reclamação" })).success).toBe(false);
    expect(await changePartnerStatus(s, SUPER, { partnerId: id, status: "paused", reason: "Reclamação confirmada" })).toEqual({ success: true, data: { status: "paused" } });
    expect(s.setStatus).toHaveBeenCalledTimes(1);
    const orphan: PartnerStatusStore = { currentStatus: async () => "blocked", setStatus: async () => "owner_required" };
    const refused = await changePartnerStatus(orphan, SUPER, { partnerId: id, status: "active", reason: "Contrato novo" });
    expect(!refused.success && refused.error.message).toContain("responsável com a conta ativa");
  });
});
