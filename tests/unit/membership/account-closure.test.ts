import { describe, expect, it, vi } from "vitest";
import { accountClosureStatus, requestAccountClosure, withdrawAccountClosure, type AccountClosureDeps, type ClosureSubmission } from "@/modules/membership/application/account-closure";
import { closureAuditAfter, closureMailLines, nextClosureRequestAt, type ClosureAccount } from "@/modules/membership/domain/account-closure";
import { buildNotice } from "@/shared/infrastructure/email/notice-email";

const NOW = new Date("2026-12-11T17:30:00Z"); // 14:30 in Brasília
const actor = { accountId: "acc-1", requestIp: "203.0.113.9" };

const account: ClosureAccount = {
  id: "acc-1",
  fullName: "Ana <Coordenação>",
  email: "ana@escola.test",
  roles: [
    {
      role: "school_admin", network: null, store: null,
      institution: { id: "sch-1", name: "Empresa X", kind: "company", status: "active", planName: "Essencial", memberLimit: 200, activeMembers: 57, contract: { version: "2026-11", acceptedAt: new Date("2026-11-02T13:00:00Z") } },
    },
    { role: "partner_owner", network: null, institution: null, store: { id: "p-1", name: "Padaria", status: "active", activePartnerships: 3, contract: null } },
  ],
};

const raw = { contactName: " Ana  Souza ", contactEmail: "Ana@Contato.test", contactPhone: "(62) 99999-9999", bestTime: "manhã", message: "Vamos encerrar o contrato\ncom a plataforma." };

function deps(over: Partial<AccountClosureDeps> = {}, allowed = true) {
  let built: ClosureSubmission | null = null;
  const d: AccountClosureDeps = {
    store: {
      account: vi.fn(async () => account),
      lastRequestAt: vi.fn(async () => null),
      openRequestAt: vi.fn(async () => null),
      withdraw: vi.fn(async () => true),
      submit: vi.fn(async (_actor, compose) => {
        built = compose(account, NOW);
        return "sent" as const;
      }),
    },
    recipients: () => ["contato@izcool.com.br", "alerta@izcool.test"],
    limiter: { hit: vi.fn(async () => ({ allowed, retryAfterSeconds: 60 })) },
    events: { record: vi.fn(async () => undefined) },
    deliverSoon: vi.fn(),
    now: () => NOW,
    ...over,
  };
  return { d, built: () => built };
}

describe("D161 domain", () => {
  it("the next request opens 24 h after the last one", () => {
    expect(nextClosureRequestAt(null, NOW)).toBeNull();
    expect(nextClosureRequestAt(new Date(NOW.getTime() - 23 * 3600e3), NOW)?.toISOString()).toBe(new Date(NOW.getTime() + 3600e3).toISOString());
    expect(nextClosureRequestAt(new Date(NOW.getTime() - 24 * 3600e3), NOW)).toBeNull();
  });

  it("the mail names the account, every role with its scope and contract, the contact, and never the IP", () => {
    const contact = { name: "Ana", email: "ana@contato.test", phone: "+5562999999999", bestTime: null, message: "linha 1\n\n## linha 2" };
    const { subject, lines } = closureMailLines(account, contact, NOW, true);
    const text = lines.join("\n");
    expect(subject).toContain("Ana <Coordenação>");
    expect(text).toContain("11/12/2026, 14:30");
    expect(text).toContain("Conta: acc-1");
    expect(text).toContain("E-mail de login: ana@escola.test");
    expect(text).toContain("RH da empresa Empresa X (instituição sch-1), tipo empresa, situação ativa");
    expect(text).toContain("limite de 200 membros, 57 ativos");
    expect(text).toContain("Contrato da instituição: versão 2026-11, aceito em 02/11/2026, 10:00");
    expect(text).toContain("dono da loja Padaria (loja p-1)");
    expect(text).toContain("Termo do parceiro: nenhum aceite registrado");
    expect(text).toContain("Parcerias ativas: 3");
    expect(text).toContain("Telefone de contato: (62) 99999-9999");
    expect(text).toContain("Melhor horário ou forma de contato: não informado");
    expect(lines).toContain("linha 1");
    expect(lines).toContain("linha 2"); // the person's text never opens a section
    expect(lines.filter((l) => l.startsWith("## "))).toEqual(["## Quem procurar", "## Mensagem", "## Conta", "## Acesso e contrato", "## Acesso e contrato", "## Registro"]);
    expect(text).toContain("IP do pedido: registrado na auditoria");
    expect(text).not.toMatch(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
    expect(closureAuditAfter(account, contact)).toEqual({
      roles: [{ role: "school_admin", network_id: null, school_id: "sch-1", partner_id: null }, { role: "partner_owner", network_id: null, school_id: null, partner_id: "p-1" }],
      contact_phone: true,
    });
  });
});

it("a message of many short lines never pushes the account data out of the mail", () => {
  const contact = { name: "Ana", email: "ana@contato.test", phone: null, bestTime: null, message: Array(300).fill("a").join("\n") };
  const { lines } = closureMailLines(account, contact, NOW, true);
  expect(lines.length).toBeLessThan(80);
  expect(lines).toContain("(a mensagem continua no painel)");
  expect(lines).toContain("Conta: acc-1");
});

describe("requestAccountClosure (D161)", () => {
  it("queues one mail to support and the alert list, reply-to the contact, and kicks delivery", async () => {
    const { d, built } = deps();
    expect(await requestAccountClosure(d, actor, raw)).toEqual({ success: true, data: { sent: true } });
    const sub = built()!;
    expect(sub.mail.to).toEqual(["contato@izcool.com.br", "alerta@izcool.test"]);
    expect(sub.mail.replyTo).toBe("ana@contato.test");
    expect(sub.mail.body).toContain("Contato: Ana Souza");
    expect(sub.contact).toMatchObject({ name: "Ana Souza", email: "ana@contato.test", phone: "+5562999999999", message: raw.message });
    expect(JSON.stringify(sub.auditAfter)).not.toContain("encerrar");
    expect(d.deliverSoon).toHaveBeenCalled();

    // The shared template renders it, escaped.
    const mail = buildNotice({ kind: "account_closure_request", to: sub.mail.to, replyTo: sub.mail.replyTo, data: { subject: sub.mail.subject, body: sub.mail.body } }, "https://x.test")!;
    expect(mail.html).toContain("Ana &lt;Coordenação&gt;");
    expect(mail.html).not.toContain("<Coordenação>");
    expect(mail.html).toMatch(/<h2 [^>]*>Quem procurar<\/h2>/);
    expect(mail.html).not.toContain("## ");
    expect(mail.html).toContain('href="https://x.test/admin/encerramentos"');
    expect(mail.text).toContain("Vamos encerrar o contrato");
  });

  it("validates the form before anything else", async () => {
    const { d } = deps();
    const r = await requestAccountClosure(d, actor, { ...raw, contactEmail: "x", contactPhone: "123", message: "curto" });
    expect(!r.success && Object.keys(r.error.fields ?? {})).toEqual(expect.arrayContaining(["contactEmail", "contactPhone", "message"]));
    expect(d.store.submit).not.toHaveBeenCalled();
    const long = await requestAccountClosure(d, actor, { ...raw, message: "a".repeat(1001) });
    expect(!long.success && long.error.fields?.message).toBeTruthy();
    const optional = await requestAccountClosure(d, actor, { ...raw, contactPhone: " ", bestTime: "" });
    expect(optional.success).toBe(true);
  });

  it("refuses a member account, a second request within 24 h and a busy IP", async () => {
    const member = deps({ store: { ...deps().d.store, submit: vi.fn(async () => "no_role" as const) } });
    const r1 = await requestAccountClosure(member.d, actor, raw);
    expect(!r1.success && r1.error.code).toBe("PRECONDITION_FAILED");
    expect(member.d.deliverSoon).not.toHaveBeenCalled();

    const soon = deps({ store: { ...deps().d.store, submit: vi.fn(async () => ({ tooSoon: new Date(NOW.getTime() + 3600e3) })) } });
    const r2 = await requestAccountClosure(soon.d, actor, raw);
    expect(!r2.success && r2.error.retryAfterSeconds).toBe(3600);

    const open = deps({ store: { ...deps().d.store, submit: vi.fn(async () => "already_open" as const) } });
    const r4 = await requestAccountClosure(open.d, actor, raw);
    expect(!r4.success && r4.error.message).toContain("já tem um pedido em andamento");

    const busy = deps({}, false);
    const r3 = await requestAccountClosure(busy.d, actor, raw);
    expect(!r3.success && r3.error.code).toBe("RATE_LIMITED");
    expect(busy.d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.account_closure" }));
    expect(busy.d.store.submit).not.toHaveBeenCalled();
  });
});

describe("accountClosureStatus (D161)", () => {
  it("says whether the form applies, the open request, or when the next one may go out", async () => {
    const last = new Date(NOW.getTime() - 2 * 3600e3);
    const { d } = deps({ store: { ...deps().d.store, lastRequestAt: vi.fn(async () => last) } });
    expect(await accountClosureStatus(d, actor)).toEqual({ eligible: true, openSince: null, nextAllowedAt: new Date(last.getTime() + 24 * 3600e3).toISOString() });
    const open = deps({ store: { ...deps().d.store, lastRequestAt: vi.fn(async () => last), openRequestAt: vi.fn(async () => last) } });
    expect(await accountClosureStatus(open.d, actor)).toEqual({ eligible: true, openSince: last.toISOString(), nextAllowedAt: null });
    const member = deps({ store: { ...deps().d.store, account: vi.fn(async () => ({ ...account, roles: [] })) } });
    expect(await accountClosureStatus(member.d, actor)).toEqual({ eligible: false, openSince: null, nextAllowedAt: null });
  });
});

describe("withdrawAccountClosure (D163)", () => {
  it("takes back the open request of the caller, and says so when there is none", async () => {
    const { d } = deps();
    expect(await withdrawAccountClosure(d, actor)).toEqual({ success: true, data: { withdrawn: true } });
    expect(d.store.withdraw).toHaveBeenCalledWith(actor);
    const none = deps({ store: { ...deps().d.store, withdraw: vi.fn(async () => false) } });
    expect(await withdrawAccountClosure(none.d, actor)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
  });
});
