import { describe, expect, it, vi } from "vitest";
import { alertFor } from "@/modules/security/application/alerts";
import { reportError } from "@/modules/security/application/error-report";
import type { SecurityEvent } from "@/modules/security/application/ports";

const actor = { accountId: "acc-1", ip: "203.0.113.9", userAgent: "UA" };
const body = { code: "INTERNAL", path: "/instituicao/membros", title: "Não foi possível salvar", digest: "abc123" };
const setup = (allowed = true) => ({
  limiter: { hit: vi.fn(async () => ({ allowed, retryAfterSeconds: 60 })) },
  events: { record: vi.fn(async (_event: SecurityEvent) => undefined) },
});

describe("reportError (D164)", () => {
  it("records the page, the title and the codes, with the account of the session, and e-mails the alert list", async () => {
    const deps = setup();
    expect(await reportError(deps, actor, { ...body, accountId: "somebody-else" })).toEqual({ success: true, data: { sent: true } });
    const event = deps.events.record.mock.calls[0]![0];
    expect(event).toMatchObject({ kind: "user.error_report", actorAccountId: "acc-1", path: "/instituicao/membros", message: "Não foi possível salvar (INTERNAL)", digest: "abc123" });
    expect(alertFor(event, 2, ["alerta@izcool.test"], new Date())?.payload.data.label).toBe("Erro enviado por um usuário");
  });

  it("says which version the person had open (D172)", async () => {
    const deps = setup();
    await reportError(deps, actor, { ...body, version: "2026.12.1" });
    expect(deps.events.record.mock.calls[0]![0].message).toBe("Não foi possível salvar (INTERNAL, versão 2026.12.1)");
    expect((await reportError(deps, actor, { ...body, version: "<b>" })).success).toBe(false);
  });

  it("refuses a query string, an unknown code and a busy sender", async () => {
    const deps = setup();
    expect((await reportError(deps, actor, { ...body, path: "/instituicao/membros?q=Maria" })).success).toBe(false);
    expect((await reportError(deps, actor, { ...body, code: "X" })).success).toBe(false);
    expect(await reportError(setup(false), actor, body)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(deps.events.record).not.toHaveBeenCalled();
  });
});
