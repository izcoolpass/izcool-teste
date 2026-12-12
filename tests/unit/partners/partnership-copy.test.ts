import { describe, expect, it } from "vitest";
import type { StorePartnershipNotice } from "@/modules/partners/application/read-models";
import { partnershipDialogCopy, partnershipNoticeLine, partnershipStatusNote } from "@/modules/partners/ui/partnership-copy";

const notice = (over: Partial<StorePartnershipNotice> = {}): StorePartnershipNotice => ({
  id: "n1", schoolName: "Colégio Sol", clientKind: "school", status: "paused", since: "2026-11-12T15:00:00Z", reason: "Reforma da cantina.", by: "school", ...over,
});

describe("partnershipNoticeLine", () => {
  it("names the school that paused, the date, the reason once and who can resume", () => {
    const line = partnershipNoticeLine(notice());
    expect(line.title).toBe("A escola Colégio Sol pausou a parceria");
    expect(line.detail).toBe("Desde 12/11/2026. Motivo: Reforma da cantina. Enquanto estiver pausada, os alunos e funcionários da escola não veem suas ofertas. Só a escola pode retomar.");
  });

  it("says 'você' when the store itself paused, and uses the company's words", () => {
    const line = partnershipNoticeLine(notice({ by: "partner", clientKind: "company", schoolName: "Fábrica Azul" }));
    expect(line.title).toBe("Você pausou a parceria com Fábrica Azul");
    expect(line.detail).toContain("os colaboradores da empresa não veem suas ofertas. Só a empresa pode retomar.");
  });

  it("covers ended parcerias, the platform and older rows without reason or author", () => {
    expect(partnershipNoticeLine(notice({ status: "ended", by: "platform" })).title).toBe("A equipe do izcool pass encerrou a parceria com Colégio Sol");
    const old = partnershipNoticeLine(notice({ status: "ended", by: null, reason: null }));
    expect(old.title).toBe("A parceria com Colégio Sol está encerrada");
    expect(old.detail).toBe("Em 12/11/2026. Suas ofertas para essa escola saíram do catálogo.");
  });
});

describe("partnershipStatusNote", () => {
  it("shows since and reason only on paused or ended rows", () => {
    expect(partnershipStatusNote("paused", "2026-11-12T15:00:00Z", "Reforma")).toBe("Pausada desde 12/11/2026 · Motivo: Reforma");
    expect(partnershipStatusNote("ended", "2026-11-12T15:00:00Z", null)).toBe("Encerrada em 12/11/2026");
    expect(partnershipStatusNote("active", "2026-11-12T15:00:00Z", "x")).toBeNull();
  });
});

describe("partnershipDialogCopy", () => {
  it("tells the school the store is notified and it can resume", () => {
    const c = partnershipDialogCopy("school", "pause", "Padaria Pão", "school");
    expect(c.title).toBe("Pausar a parceria com Padaria Pão?");
    expect(c.description).toContain("A loja recebe um aviso com o motivo. Você pode retomar a parceria quando quiser.");
    expect(c.reasonHelp).toBe("De 10 a 300 caracteres. A loja vê este texto no aviso.");
  });

  it("tells the store only the company resumes", () => {
    const c = partnershipDialogCopy("partner", "pause", "Fábrica Azul", "company");
    expect(c.description).toContain("os colaboradores da empresa não veem as ofertas da loja");
    expect(c.description).toContain("A empresa recebe um aviso com o motivo. Só a empresa pode retomar a parceria.");
  });

  it("ending explains a new invite is needed", () => {
    expect(partnershipDialogCopy("school", "end", "Padaria Pão", "school").description).toContain("convidar a loja de novo");
  });
});
