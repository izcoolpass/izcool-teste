import { describe, expect, it } from "vitest";
import { cents } from "@/shared/domain/money";
import { networkSummaryNotice } from "@/modules/statistics/domain/network-summary";

describe("networkSummaryNotice (D181)", () => {
  it("names the month and the network in the title and gives the month's numbers", () => {
    const { title, body } = networkSummaryNotice("Rede Alfa", "novembro de 2026", { units: 3, members: 1200, uses: 340, savedCents: cents(1234500), problems: 2 });
    expect(title).toBe("Resumo de novembro de 2026: Rede Alfa");
    expect(body).toContain("3 unidades na rede");
    expect(body).toContain("1.200 membros ativos agora");
    expect(body).toContain("340 usos aprovados");
    expect(body).toMatch(/R\$\s12\.345,00/);
    expect(body).toContain("2 unidades com problema agora.");
  });

  it("says it in the singular and when there is no problem", () => {
    const { body } = networkSummaryNotice("Rede Alfa", "novembro de 2026", { units: 1, members: 1, uses: 1, savedCents: cents(0), problems: 0 });
    expect(body).toContain("1 unidade na rede e 1 membro ativo");
    expect(body).toContain("1 uso aprovado");
    expect(body).toContain("Nenhuma unidade com problema agora.");
  });

  it("keeps the title within the inbox's 120 characters and the body within 500", () => {
    const { title, body } = networkSummaryNotice("R".repeat(300), "novembro de 2026", { units: 1, members: 1, uses: 1, savedCents: cents(1), problems: 1 });
    expect(title).toHaveLength(120);
    expect(body.length).toBeLessThanOrEqual(500);
  });
});
