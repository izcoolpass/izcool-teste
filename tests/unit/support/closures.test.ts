import { describe, expect, it } from "vitest";
import { cancelClosure, closureDetail, concludeClosure, listClosures, updateClosure } from "@/modules/support/application/closures";
import { closureWait } from "@/modules/support/domain/closure";
import { buildNotice } from "@/shared/infrastructure/email/notice-email";
import { ADMIN, ADMIN_ID, makeDeps, NOT_SUPER, REASON, TARGET_ID } from "./harness";

const REQUEST = "66666666-6666-4666-8666-666666666666";
const target = { requestId: REQUEST, accountId: TARGET_ID };
const raw = { ...target, reason: REASON, adminPassword: "senha-do-admin" };

describe("closureWait (D163)", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  it("is late only after 15 whole days, and only while open", () => {
    expect(closureWait({ createdAt: "2026-12-20T11:00:00Z", closedAt: null }, now)).toEqual({ days: 0, late: false });
    expect(closureWait({ createdAt: "2026-12-05T12:00:00Z", closedAt: null }, now)).toEqual({ days: 15, late: false });
    expect(closureWait({ createdAt: "2026-12-04T12:00:00Z", closedAt: null }, now)).toEqual({ days: 16, late: true });
    expect(closureWait({ createdAt: "2026-11-01T12:00:00Z", closedAt: "2026-12-01T12:00:00Z" }, now)).toEqual({ days: 30, late: false });
  });
});

describe("closure requests (D163)", () => {
  it("only a super admin reads or changes them", async () => {
    const deps = makeDeps();
    for (const result of [await listClosures(deps, NOT_SUPER, 1), await closureDetail(deps, NOT_SUPER, REQUEST), await updateClosure(deps, NOT_SUPER, { ...target, status: "new", note: "" }), await cancelClosure(deps, NOT_SUPER, raw), await concludeClosure(deps, NOT_SUPER, raw)]) {
      expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    }
    for (const port of [deps.closures.list, deps.closures.find, deps.closures.progress, deps.closures.cancel, deps.closures.conclude]) expect(port).not.toHaveBeenCalled();
  });

  it("the progress form moves between Novo and Em contato only", async () => {
    const deps = makeDeps();
    expect(await updateClosure(deps, ADMIN, { ...target, status: "in_contact", note: " Ligar amanhã " })).toMatchObject({ success: true });
    expect(deps.closures.progress).toHaveBeenCalledWith(target, { status: "in_contact", note: "Ligar amanhã" }, ADMIN);
    expect(await updateClosure(deps, ADMIN, { ...target, status: "concluded", note: "" })).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("cancelling needs a reason, and a closed request refuses", async () => {
    const deps = makeDeps();
    expect(await cancelClosure(deps, ADMIN, { ...raw, reason: "curto" })).toMatchObject({ success: false, error: { fields: { reason: expect.any(Array) } } });
    expect(await cancelClosure(deps, ADMIN, raw)).toMatchObject({ success: true });
    expect(deps.deliverSoon).toHaveBeenCalledTimes(1);
    expect(await cancelClosure(makeDeps({ closures: { cancel: async () => false } }), ADMIN, raw)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });

  it("concluding checks the password first and never the admin's own account", async () => {
    const wrong = makeDeps({ auth: { confirmPassword: async () => "wrong" as const } });
    expect(await concludeClosure(wrong, ADMIN, raw)).toMatchObject({ success: false, error: { fields: { adminPassword: ["Senha incorreta."] } } });
    expect(wrong.closures.conclude).not.toHaveBeenCalled();

    const own = makeDeps();
    expect(await concludeClosure(own, ADMIN, { ...raw, accountId: ADMIN_ID })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    expect(own.closures.conclude).not.toHaveBeenCalled();

    const fine = makeDeps();
    expect(await concludeClosure(fine, ADMIN, raw)).toEqual({ success: true, data: { rolesRemoved: 1 } });
    expect(fine.closures.conclude).toHaveBeenCalledWith(target, REASON, ADMIN);
    expect(fine.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "support.closure_conclude" }));
  });

  it("names every scope that would lose its only person in charge", async () => {
    const deps = makeDeps({ closures: { conclude: async () => ({ kind: "sole_admin", scopes: [{ role: "school_admin", name: "Colégio A" }, { role: "partner_owner", name: "Padaria" }] }) } });
    const result = await concludeClosure(deps, ADMIN, raw);
    expect(!result.success && result.error.message).toMatch(/Colégio A.*Padaria/);
    expect(deps.events.record).not.toHaveBeenCalled();
  });
});

describe("closure e-mails (D163)", () => {
  it("the cancellation carries the escaped reason; the conclusion says the card stays", () => {
    const cancelled = buildNotice({ kind: "account_closure_cancelled", to: "a@b.test", data: { reason: "Foi <engano>" } }, "https://x.test")!;
    expect(cancelled.html).toContain("Motivo: Foi &lt;engano&gt;");
    expect(buildNotice({ kind: "account_closure_cancelled", to: "a@b.test", data: {} }, "https://x.test")).toBeNull();
    expect(buildNotice({ kind: "account_closure_concluded", to: "a@b.test", data: {} }, "https://x.test")!.text).toContain("acessos de equipe foram removidos");
  });
});
