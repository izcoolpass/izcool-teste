import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CardVerdict } from "@/modules/counter/ui/card-verdict";
import type { LookupCardView } from "@/modules/counter/application/counter";

afterEach(cleanup);

const card = (over: Partial<LookupCardView>): LookupCardView => ({
  memberId: "m1", name: "Maria Souza", code: "KNN-7F4K2", birthDate: "2005-05-05", kind: "student", schoolName: "Escola Azul", clientKind: "school", timeZone: "America/Sao_Paulo",
  validUntil: null, photoUrl: null, missingPhoto: "pending", problems: ["foto_pendente"], visitNumber: 1, lastVisitAt: null, courtesy: null, courtesyUsed: false, valueMode: "estimated", offers: [], ...over,
});
const show = (c: LookupCardView) => render(<CardVerdict card={c} method="member_code" action={vi.fn()} onResult={vi.fn()} onBack={vi.fn()} />);

describe("CardVerdict, refused for the photo (D178)", () => {
  it.each([
    ["never_sent", "Foto ainda não enviada", /ainda está sem foto/, /entra em Foto e envia/],
    ["pending", "Foto esperando aprovação", /esperando a escola aprovar/, /Quem aprova é a escola/],
    ["rejected", "A escola pediu outra foto", /pediu uma foto nova/, /envia outra foto/],
  ] as const)("%s says why, what to tell the person and the next step", (state, title, say, next) => {
    show(card({ missingPhoto: state }));
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText("Diga à pessoa")).toBeTruthy();
    expect(screen.getByText(say)).toBeTruthy();
    expect(screen.getByText("Próximo passo")).toBeTruthy();
    expect(screen.getByText(next)).toBeTruthy();
  });

  it("keeps the generic text when the photo is not the only story or no state came", () => {
    show(card({ missingPhoto: null }));
    expect(screen.getByText("Foto ainda não aprovada")).toBeTruthy();
    expect(screen.queryByText("Diga à pessoa")).toBeNull();
  });

  const offer = { benefitId: "b1", title: "Almoço", offerType: "permanente", typeLabel: "Permanente", discountText: "20%", rulesText: "Sem limite", note: null, verdict: { ok: true } } as LookupCardView["offers"][number];

  it("offers the one courtesy, says it is the only one, and asks for no photo check when there is no photo (D183)", () => {
    show(card({ missingPhoto: "never_sent", courtesy: "foto_pendente", offers: [offer] }));
    expect(screen.getByText("Desconto só com a cortesia única.")).toBeTruthy();
    expect(screen.getByText(/ainda está sem foto.*uma única vez\. Na próxima, a foto precisa estar aprovada/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Conceder cortesia única" }));
    expect(screen.getByRole("button", { name: "Conceder cortesia e registrar" })).toBeTruthy();
    expect(screen.queryByText("Conferi o rosto com a foto")).toBeNull();
  });

  it("a suspended card with a photo keeps the photo check in its courtesy", () => {
    show(card({ missingPhoto: null, photoUrl: "/f", problems: ["aluno_suspenso"], courtesy: "aluno_suspenso", offers: [offer] }));
    expect(screen.getByText(/a carteirinha precisa estar em dia/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Conceder cortesia única" }));
    expect(screen.getByText("Conferi o rosto com a foto")).toBeTruthy();
  });

  it("says when the courtesy was already used, with no button (D183)", () => {
    show(card({ courtesyUsed: true, offers: [offer] }));
    expect(screen.getByText("Já foi usada. Não dá para conceder outra.")).toBeTruthy();
    expect(screen.getByText(/já foi usada\. Para ter o desconto, a foto precisa estar aprovada/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conceder cortesia única" })).toBeNull();
  });

  it("says empresa for a company", () => {
    show(card({ missingPhoto: "rejected", clientKind: "company" }));
    expect(screen.getByText("A empresa pediu outra foto")).toBeTruthy();
  });
});
