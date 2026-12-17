import { describe, expect, it } from "vitest";
import { adminSiteUrl, buildNotice, escapeHtml, noticePayload, outcomeFromStatus } from "@/shared/infrastructure/email/notice-email";

const SITE = "https://app.izcool.com.br/";

describe("email.notice payload", () => {
  it("accepts every notice kind and rejects anything else", () => {
    for (const kind of ["support_account_suspended", "support_account_reactivated", "support_signed_out"]) {
      expect(noticePayload.safeParse({ kind, to: "a@b.co", data: {} }).success).toBe(true);
    }
    expect(noticePayload.safeParse({ kind: "alert", to: ["a@b.co", "c@d.co"], data: {} }).success).toBe(true);
    expect(noticePayload.safeParse({ kind: "alert", to: [], data: {} }).success).toBe(false);
    expect(noticePayload.safeParse({ kind: "alert", to: ["a@b.co", "nao-e-email"], data: {} }).success).toBe(false);
    expect(noticePayload.safeParse({ kind: "alert", to: "a@b.co", data: { kind: "app.error" } }).success).toBe(true);
    expect(noticePayload.safeParse({ kind: "support_email_changed", to: "a@b.co", data: {} }).success).toBe(true);
    expect(noticePayload.safeParse({ kind: "spam", to: "a@b.co", data: {} }).success).toBe(false);
    expect(noticePayload.safeParse({ kind: "alert", to: "not-an-email", data: {} }).success).toBe(false);
    expect(noticePayload.safeParse({ kind: "alert", to: "a@b.co", data: { n: 1 } }).success).toBe(false);
  });
});

describe("buildNotice", () => {
  it("alert: pt-BR subject with the path and a link by code", () => {
    const mail = buildNotice({ kind: "alert", to: "a@b.co", data: { kind: "app.error", label: "Erro do servidor", severity: "warning", path: "/instituicao/x", message: "Erro", digest: "abc123" } }, SITE)!;
    expect(mail.subject).toBe("[Izcool pass] Erro do servidor: /instituicao/x");
    expect(mail.html).toContain('src="https://app.izcool.com.br/brand/email-logo-600.png"');
    expect(mail.html).toContain('href="https://app.izcool.com.br/admin/seguranca?code=abc123"');
    expect(mail.text).toContain("https://app.izcool.com.br/admin/seguranca?code=abc123");
  });

  it("alert without a digest links by kind", () => {
    const mail = buildNotice({ kind: "alert", to: "a@b.co", data: { kind: "counter.pin_lockout", severity: "critical", path: "", message: "" } }, SITE)!;
    expect(mail.text).toContain("/admin/seguranca?kind=counter.pin_lockout");
    expect(mail.subject).toBe("[Izcool pass] counter.pin_lockout");
  });

  it("alert uses the label the producer resolved, falling back to the raw kind", () => {
    const mail = buildNotice({ kind: "alert", to: "a@b.co", data: { kind: "counter.pin_lockout", label: "Balcão bloqueado por PIN", severity: "critical" } }, SITE)!;
    expect(mail.subject).toBe("[Izcool pass] Balcão bloqueado por PIN");
    expect(mail.text).toContain("Tipo: Balcão bloqueado por PIN");
  });

  it("escapes every interpolated value in HTML and keeps the subject on one line", () => {
    const mail = buildNotice(
      { kind: "alert", to: "a@b.co", data: { kind: "app.error", severity: "<b>", path: "/a\r\nBcc: x", message: '<script>alert("1")</script>', digest: 'x"><i>' } },
      SITE,
    )!;
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<i>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  it("support_email_changed: fixed subject, masked address, contact", () => {
    const mail = buildNotice({ kind: "support_email_changed", to: "a@b.co", data: { newEmailMasked: "j***@gmail.com" } }, SITE)!;
    expect(mail.subject).toBe("Seu e-mail do Izcool pass foi alterado pelo suporte");
    expect(mail.text).toContain("j***@gmail.com");
    expect(mail.text).toContain("contato@izcool.com.br");
  });

  it("support_email_changed without the masked address cannot be built", () => {
    expect(buildNotice({ kind: "support_email_changed", to: "a@b.co", data: {} }, SITE)).toBeNull();
  });
});

describe("account notices (D117)", () => {
  it.each([
    ["support_account_suspended", "Sua conta do Izcool pass foi suspensa", "suspendeu a sua conta"],
    ["support_account_reactivated", "Sua conta do Izcool pass foi reativada", "reativou a sua conta"],
    ["support_signed_out", "Você foi desconectado do Izcool pass", "encerrou as suas sessões"],
  ] as const)("%s: pt-BR subject, what happened, and who to call", (kind, subject, what) => {
    const mail = buildNotice({ kind, to: "a@b.co", data: {} }, SITE)!;
    expect(mail.subject).toBe(subject);
    expect(mail.text).toContain(what);
    expect(mail.text).toContain("Se não reconhece essa ação, fale com contato@izcool.com.br.");
    expect(mail.html).toContain("contato@izcool.com.br");
    expect(mail.text).not.toContain("!");
  });
});

describe("outcomeFromStatus", () => {
  it.each([200, 201, 202])("%i is sent", (s) => expect(outcomeFromStatus(s)).toEqual({ kind: "sent" }));
  it.each([429, 500, 502, 503])("%i is retried", (s) => expect(outcomeFromStatus(s).kind).toBe("retry"));
  it.each([400, 401, 403, 422])("%i fails with a pt-BR reason", (s) => {
    const o = outcomeFromStatus(s);
    expect(o).toMatchObject({ kind: "failed" });
    expect(o.kind === "failed" && o.error).toContain(`HTTP ${s}`);
  });
});

describe("adminSiteUrl (D119)", () => {
  it("prefers the admin address and falls back to the site URL", () => {
    expect(adminSiteUrl({ ADMIN_SITE_URL: "https://admin.izcool.com.br", NEXT_PUBLIC_SITE_URL: "https://app.izcool.com.br" })).toBe("https://admin.izcool.com.br");
    expect(adminSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://app.izcool.com.br" })).toBe("https://app.izcool.com.br");
  });

  it("builds the alert link on the admin address", () => {
    const mail = buildNotice({ kind: "alert", to: "a@b.co", data: { kind: "app.error", digest: "abc" } }, "https://admin.izcool.com.br")!;
    expect(mail.text).toContain("https://admin.izcool.com.br/admin/seguranca?code=abc");
  });
});

describe("mfa_changed notice (D120)", () => {
  const build = (what: string) => buildNotice({ kind: "mfa_changed", to: "a@b.co", data: { what } }, SITE);

  it("says what happened, in pt-BR, with the support contact", () => {
    expect(build("enabled")!.text).toContain("foi ativada.");
    expect(build("recovered")!.text).toContain("foi redefinida por código de recuperação.");
    expect(build("reset")!.text).toContain("foi redefinida pelo suporte.");
    expect(build("enabled")!.text).toContain("Se não foi você, fale com contato@izcool.com.br.");
  });

  it("refuses an unknown value instead of printing it", () => {
    expect(build("<script>")).toBeNull();
    expect(noticePayload.safeParse({ kind: "mfa_changed", to: "a@b.co", data: { what: "reset" } }).success).toBe(true);
  });
});

describe("guardian_linked notice (D134)", () => {
  it("names the child by first name and escapes the school name", () => {
    const mail = buildNotice({ kind: "guardian_linked", to: "a@b.co", data: { childFirstName: "Ana", schoolName: "Escola <b>X</b>" } }, SITE)!;
    expect(mail.subject).toBe("Você agora pode abrir a carteirinha de Ana no Izcool pass");
    expect(mail.html).toContain("Escola &lt;b&gt;X&lt;/b&gt;");
    expect(mail.html).toContain('href="https://app.izcool.com.br/login"');
  });

  it("sends nothing without a child name", () => {
    expect(buildNotice({ kind: "guardian_linked", to: "a@b.co", data: {} }, SITE)).toBeNull();
  });

  it("lists siblings in ONE notice when the school's import links several children (D135)", () => {
    const mail = buildNotice({ kind: "guardian_linked", to: "a@b.co", data: { childFirstName: "Ana, Bia e Caio", childCount: "3", schoolName: "Escola X" } }, SITE)!;
    expect(mail.subject).toBe("Você agora pode abrir as carteirinhas de Ana, Bia e Caio no Izcool pass");
    expect(mail.text).toContain("responsável por Ana, Bia e Caio");
  });
});

describe("role invitation mail (D175)", () => {
  const data = { invitationId: "x", scopeName: "Escola <Alfa>", access: "Coordenar a escola: carteirinhas", deadline: "24/12/2026" };

  it("names the scope, the access and the last day, links to /convites without a token, escapes values", () => {
    const mail = buildNotice({ kind: "role_invitation", to: "a@b.co", data }, SITE)!;
    expect(mail.subject).toBe("Convite para administrar Escola <Alfa>");
    expect(mail.html).toContain("Escola &lt;Alfa&gt;");
    expect(mail.text).toContain("O último dia para aceitar é 24/12/2026.");
    expect(mail.text).toContain("Nada muda na sua conta enquanto você não aceitar");
    expect(mail.text).toContain("Ver o convite: https://app.izcool.com.br/convites");
    expect(mail.text).not.toContain("?");
  });

  it("is dropped when a value is missing or the date is malformed", () => {
    expect(buildNotice({ kind: "role_invitation", to: "a@b.co", data: { ...data, scopeName: "" } }, SITE)).toBeNull();
    expect(buildNotice({ kind: "role_invitation", to: "a@b.co", data: { ...data, deadline: "amanhã" } }, SITE)).toBeNull();
    expect(buildNotice({ kind: "role_invitation", to: "a@b.co", data: { ...data, access: "" } }, SITE)).toBeNull();
  });
});
