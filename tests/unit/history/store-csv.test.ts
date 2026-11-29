import { describe, expect, it } from "vitest";
import { EXPORT_MAX_ROWS, stampLabel, storeHistoryCsv, storeHistoryFilename } from "@/modules/history/domain/store-csv";
import type { StoreUse } from "@/modules/history/domain/types";

const use = (over: Partial<StoreUse> = {}): StoreUse => ({
  id: "r1", at: new Date("2026-11-15T17:30:00Z"), timeZone: "America/Sao_Paulo", schoolName: "Colégio Aurora", memberCode: "AUR-7F4K2", memberKind: "student",
  benefitTitle: "20% no almoço", attendant: "Sérgio", purchaseCents: 4500, discountCents: 900, savedCents: 900, status: "approved", courtesy: false, cancelReason: null, cancellable: false, ...over,
});

const lines = (csv: string) => csv.replace(/^﻿/, "").split("\r\n").filter(Boolean);

describe("storeHistoryCsv", () => {
  it("starts with a BOM, uses ; and a decimal comma, and the school's clock", () => {
    const csv = storeHistoryCsv([use()], false);
    expect(csv.startsWith("﻿")).toBe(true);
    const [header, row] = lines(csv);
    expect(header).toBe("Data e hora;Escola;Código da carteirinha;Tipo;Benefício;Atendente;Compra (R$);Desconto (R$);Economia (R$);Situação;Cortesia;Motivo do cancelamento");
    expect(row).toBe("15/11/2026 14:30;Colégio Aurora;AUR-7F4K2;Aluno;20% no almoço;Sérgio;45,00;9,00;9,00;Registrado;Não;");
  });

  it("never carries a CPF, a name or a photo column", () => {
    const header = lines(storeHistoryCsv([], false))[0] ?? "";
    expect(header).not.toMatch(/cpf|nome|foto/i);
  });

  it("reads an erased member (D58) as Cadastro apagado and leaves the kind blank", () => {
    const row = lines(storeHistoryCsv([use({ memberCode: null, memberKind: null })], false))[1] ?? "";
    expect(row.split(";").slice(2, 4)).toEqual(["Cadastro apagado", ""]);
  });

  it("marks a courtesy and a cancellation with its reason", () => {
    const row = lines(storeHistoryCsv([use({ status: "cancelled", courtesy: true, cancelReason: "Cliente desistiu" })], false))[1] ?? "";
    expect(row.split(";").slice(9)).toEqual(["Cancelado", "Sim", "Cliente desistiu"]);
  });

  it("leaves the purchase blank when none was typed", () => {
    const row = lines(storeHistoryCsv([use({ purchaseCents: null })], false))[1] ?? "";
    expect(row.split(";")[6]).toBe("");
  });

  it("neutralizes anything a spreadsheet would run as a formula", () => {
    const row = lines(storeHistoryCsv([use({ benefitTitle: '=HYPERLINK("http://x")', attendant: "+55 11", schoolName: "@escola" })], false))[1] ?? "";
    expect(row).toContain("'@escola");
    expect(row).toContain("'+55 11");
    expect(row).toContain('"\'=HYPERLINK(""http://x"")"');
  });

  it("adds a last line saying so when the list was cut", () => {
    const all = lines(storeHistoryCsv([use()], true));
    expect(all).toHaveLength(3);
    expect(all[2]).toContain(`${EXPORT_MAX_ROWS} usos mais recentes`);
    expect(lines(storeHistoryCsv([use()], false))).toHaveLength(2);
  });
});

describe("stampLabel and filename", () => {
  it("shows the same instant in each school's zone, 24-hour clock", () => {
    const at = new Date("2026-11-16T02:05:00Z");
    expect(stampLabel(at, "America/Sao_Paulo")).toBe("15/11/2026 23:05");
    expect(stampLabel(at, "America/Manaus")).toBe("15/11/2026 22:05");
    expect(stampLabel(new Date("2026-11-15T00:10:00Z"), "UTC")).toBe("15/11/2026 00:10");
  });

  it("names the file after the range", () => expect(storeHistoryFilename("2026-10-17", "2026-11-15")).toBe("historico-loja-2026-10-17-a-2026-11-15.csv"));
});
