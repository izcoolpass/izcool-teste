import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CardVerdict } from "@/modules/counter/ui/card-verdict";
import type { LookupCardView } from "@/modules/counter/application/counter";

afterEach(cleanup);

const card = (over: Partial<LookupCardView>): LookupCardView => ({
  memberId: "m1", name: "Maria Souza", code: "KNN-7F4K2", birthDate: "2005-05-05", kind: "student", schoolName: "Escola Azul", clientKind: "school", timeZone: "America/Sao_Paulo",
  validUntil: null, photoUrl: null, missingPhoto: "pending", problems: ["foto_pendente"], visitNumber: 1, lastVisitAt: null, courtesy: null, valueMode: "estimated", offers: [], ...over,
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

  it("says empresa for a company", () => {
    show(card({ missingPhoto: "rejected", clientKind: "company" }));
    expect(screen.getByText("A empresa pediu outra foto")).toBeTruthy();
  });
});
