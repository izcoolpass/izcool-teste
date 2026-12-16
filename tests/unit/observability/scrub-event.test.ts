import { describe, expect, it } from "vitest";
import { sentryOptions, TRACES_SAMPLE_RATE } from "@/shared/infrastructure/observability/sentry-options";
import { scrubSentryPayload } from "@/shared/infrastructure/observability/scrub-event";

const CPF = "123.456.789-09";
const EMAIL = "maria.souza@escola.com.br";
const PHONE = "(11) 91234-5678";

describe("scrubSentryPayload", () => {
  it("removes a CPF, an e-mail and a phone number from an exception message", () => {
    const event = { exception: { values: [{ type: "Error", value: `falha para ${EMAIL}, CPF ${CPF}, tel ${PHONE}` }] }, message: `cpf ${CPF}` };
    const text = JSON.stringify(scrubSentryPayload(event));
    for (const secret of [EMAIL, CPF, PHONE, "12345678909"]) expect(text).not.toContain(secret);
    expect(text).toContain("[cpf]");
    expect(text).toContain("[email]");
    expect(text).toContain("[phone]");
  });

  it("drops the query string of request URLs, breadcrumbs and transaction names", () => {
    const event = {
      request: { url: `https://app.izcool.app/ativar?cpf=${CPF}&email=${EMAIL}`, query_string: `cpf=${CPF}`, method: "GET" },
      transaction: `/instituicao/membros?busca=${EMAIL}`,
      breadcrumbs: [{ category: "navigation", data: { from: "/a?cpf=12345678909", to: `/b?x=${EMAIL}#frag` } }],
    };
    const out = scrubSentryPayload(event);
    expect(out.request.url).toBe("https://app.izcool.app/ativar");
    expect("query_string" in out.request).toBe(false);
    expect(out.transaction).toBe("/instituicao/membros");
    expect(out.breadcrumbs[0]!.data).toEqual({ from: "/a", to: "/b" });
    expect(JSON.stringify(out)).not.toMatch(/12345678909|maria\.souza|\?/);
  });

  it("drops a query string embedded in free text", () => {
    const out = scrubSentryPayload({ message: "GET https://x.test/api/y?cpf=12345678909&a=1 failed" });
    expect(out.message).toBe("GET https://x.test/api/y failed");
  });

  it("removes cookies, credential headers, the client IP, the user block and the request body", () => {
    const event = {
      user: { id: "u1", email: EMAIL, ip_address: "203.0.113.9" },
      request: {
        cookies: { "sb-abc-auth-token": "secret" },
        headers: { Cookie: "sb=1", Authorization: "Bearer abc", "x-forwarded-for": "203.0.113.9", "user-agent": "UA" },
        data: { cpf: CPF },
      },
    };
    const out = scrubSentryPayload(event) as Record<string, unknown>;
    expect("user" in out).toBe(false);
    const request = out.request as Record<string, unknown>;
    expect(request).toEqual({ headers: { "user-agent": "UA" } });
    expect(JSON.stringify(out)).not.toMatch(/203\.0\.113\.9|secret|Bearer/);
  });

  it("scrubs extra fields at any depth, arrays included, and keeps harmless values", () => {
    const out = scrubSentryPayload({ extra: { meta: { who: [EMAIL, { cpf: CPF }], count: 3, ok: true } }, level: "error" });
    expect(out).toEqual({ extra: { meta: { who: ["[email]", { cpf: "[cpf]" }], count: 3, ok: true } }, level: "error" });
  });

  it("never keeps what it did not inspect (nesting past the limit)", () => {
    let deep: unknown = { cpf: CPF };
    for (let i = 0; i < 20; i += 1) deep = { next: deep };
    expect(JSON.stringify(scrubSentryPayload({ extra: deep }))).not.toContain(CPF);
  });
});

describe("sentryOptions", () => {
  it("is inert without a DSN and never collects default PII, replay or feedback", () => {
    const options = sentryOptions(undefined, "local");
    expect(options.enabled).toBe(false);
    expect(options.sendDefaultPii).toBe(false);
    expect(options).not.toHaveProperty("replaysSessionSampleRate");
    expect(options).not.toHaveProperty("integrations");
  });

  it("turns on with a DSN, samples traces lightly and scrubs every hook", () => {
    const options = sentryOptions("https://k@o1.ingest.sentry.io/1", "production");
    expect(options).toMatchObject({ enabled: true, environment: "production", tracesSampleRate: TRACES_SAMPLE_RATE });
    expect(TRACES_SAMPLE_RATE).toBe(0.1);
    expect(options.beforeSend({ message: `a ${EMAIL}` })).toEqual({ message: "a [email]" });
    expect(options.beforeBreadcrumb({ message: `a ${CPF}` })).toEqual({ message: "a [cpf]" });
  });
});
