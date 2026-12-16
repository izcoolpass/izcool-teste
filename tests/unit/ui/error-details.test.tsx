import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "@/shared/config/version";
import { ERROR_CODES } from "@/shared/kernel/errors";
import { fail } from "@/shared/kernel/result";
import { Alert } from "@/shared/ui/alert";
import { ErrorExplanation } from "@/shared/ui/error-details";
import { FormError } from "@/shared/ui/form-status";

describe("ErrorExplanation", () => {
  it("explains every error code, with what happened and what to do", () => {
    for (const code of ERROR_CODES) {
      const html = renderToStaticMarkup(<ErrorExplanation code={code} />);
      expect(html).toContain("O que aconteceu");
      expect(html).toContain("O que fazer");
      expect(html).toContain(`Código do erro: ${code}`);
      expect(html).toContain(`Versão ${APP_VERSION}`);
    }
  });

  it("offers the report to support only for errors the person cannot solve alone", () => {
    const offers = ERROR_CODES.filter((code) => renderToStaticMarkup(<ErrorExplanation code={code} />).includes("Enviar ao suporte"));
    expect(offers).toEqual(["FORBIDDEN", "NOT_FOUND", "CONFLICT", "PRECONDITION_FAILED", "UNAVAILABLE", "INTERNAL"]);
  });

  it("lists each distinct field problem once and shows the support digest", () => {
    const html = renderToStaticMarkup(<ErrorExplanation code="VALIDATION_FAILED" fields={{ cpf: ["Informe um CPF válido."], email: ["Informe um CPF válido.", "E-mail inválido."] }} digest="abc123" />);
    expect(html.match(/Informe um CPF válido\./g)).toHaveLength(1);
    expect(html).toContain("E-mail inválido.");
    expect(html).toContain("Código para o suporte: abc123");
  });
});

describe("Alert details", () => {
  it("hides long text behind a native Mais informações / Menos informações toggle, and shows no toggle without details", () => {
    const withDetails = renderToStaticMarkup(<Alert title="Falhou" details={<p>Texto longo</p>}>Resumo</Alert>);
    expect(withDetails).toContain("<details");
    expect(withDetails).toContain("Mais informações");
    expect(withDetails).toContain("Menos informações");
    expect(withDetails).toContain("Texto longo");
    expect(renderToStaticMarkup(<Alert title="Falhou">Resumo</Alert>)).not.toContain("<details");
  });
});

describe("FormError", () => {
  it("explains the code of a failed action, or uses the explanation the screen gives", () => {
    const state = fail("RATE_LIMITED");
    expect(renderToStaticMarkup(<FormError state={state} />)).toContain("limite de tentativas");
    const custom = renderToStaticMarkup(<FormError state={state} details={<p>Explicação da tela</p>} />);
    expect(custom).toContain("Explicação da tela");
    expect(custom).not.toContain("limite de tentativas");
  });

  it("renders nothing for a success, a missing state or field-only validation", () => {
    expect(renderToStaticMarkup(<FormError state={null} />)).toBe("");
    expect(renderToStaticMarkup(<FormError state={fail("VALIDATION_FAILED", { fields: { cpf: ["Informe um CPF válido."] } })} />)).toBe("");
  });
});
