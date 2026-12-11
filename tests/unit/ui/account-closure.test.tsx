import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountClosure } from "@/modules/membership/ui/account-closure";

const action = async () => null;
const render = (lastRequestedAt: string | null, nextAllowedAt: string | null) =>
  renderToStaticMarkup(<AccountClosure status={{ lastRequestedAt, nextAllowedAt }} name="Ana Souza" email="ana@escola.com.br" action={action} />);

describe("D161 account closure states", () => {
  it("never sent: the form, prefilled with the login e-mail", () => {
    const html = render(null, null);
    expect(html).not.toContain("Pedido enviado em");
    expect(html).toContain("Enviar pedido de encerramento");
    expect(html).toContain('value="ana@escola.com.br"');
    expect(html).toContain('name="message"');
  });

  it("sent within 24 h: the note and when it can go again, no form", () => {
    const html = render("2026-12-11T15:30:00.000Z", "2026-12-12T15:30:00.000Z");
    expect(html).toContain("Pedido enviado em 11/12, 12:30.");
    expect(html).toContain("A equipe da izcool vai entrar em contato pelo e-mail ou telefone informados.");
    expect(html).toContain("a partir de 12/12, 12:30");
    expect(html).not.toContain("<form");
  });

  it("sent more than 24 h ago: the note and the form to send again", () => {
    const html = render("2026-12-09T15:30:00.000Z", null);
    expect(html).toContain("Pedido enviado em 09/12, 12:30.");
    expect(html).not.toContain("a partir de");
    expect(html).toContain("Enviar de novo");
  });
});
