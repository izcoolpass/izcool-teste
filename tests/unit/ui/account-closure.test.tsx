import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountClosure } from "@/modules/membership/ui/account-closure";

const action = async () => null;
const render = (openSince: string | null, nextAllowedAt: string | null, soleOf: string[] = []) =>
  renderToStaticMarkup(<AccountClosure status={{ openSince, nextAllowedAt }} soleOf={soleOf} name="Ana Souza" email="ana@escola.com.br" action={action} withdraw={action} />);

describe("D161/D163 account closure states", () => {
  it("nothing open: the form, prefilled with the login e-mail", () => {
    const html = render(null, null);
    expect(html).toContain("Enviar pedido de encerramento");
    expect(html).toContain('value="ana@escola.com.br"');
    expect(html).toContain('name="message"');
    expect(html).not.toContain("Retirar o pedido");
  });

  it("an open request: when it was sent and the way to take it back, no form", () => {
    const html = render("2026-12-11T15:30:00.000Z", null);
    expect(html).toContain("Pedido enviado em 11/12, 12:30.");
    expect(html).toContain("a sua conta continua ativa");
    expect(html).toContain("Retirar o pedido");
    expect(html).not.toContain("<form");
  });

  it("D179: the only person in charge reads it before sending and while the request is open; others never do", () => {
    const note = "Você é a única pessoa ativa responsável pela loja Padaria.";
    const form = render(null, null, [note]);
    expect(form.indexOf(note)).toBeGreaterThan(-1);
    expect(form.indexOf(note)).toBeLessThan(form.indexOf("Enviar pedido de encerramento"));
    expect(render("2026-12-11T15:30:00.000Z", null, [note])).toContain(note);
    expect(render(null, null)).not.toContain("outra pessoa precisa assumir");
  });

  it("closed within 24 h: when the next one may go out, no form", () => {
    const html = render(null, "2026-12-12T15:30:00.000Z");
    expect(html).toContain("a partir de 12/12, 12:30");
    expect(html).not.toContain("<form");
  });
});
