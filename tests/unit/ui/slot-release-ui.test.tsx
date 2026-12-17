import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OwnSlotRelease } from "@/modules/dependents";
import { SlotReleaseStatus } from "@/modules/dependents/ui/slot-release-status";
import { SlotRequestsSwitch } from "@/modules/dependents/ui/slot-requests-switch";

const action = async () => null;
const release = (over: Partial<OwnSlotRelease>): OwnSlotRelease => ({ slotIndex: 1, lockedUntil: "2027-06-01T12:00:00.000Z", eligibility: { kind: "eligible" }, request: null, ...over });
const render = (r: OwnSlotRelease) => renderToStaticMarkup(<SlotReleaseStatus release={r} org="escola" action={action} />);
const REFUSED = { status: "rejected" as const, reason: "Preciso da vaga", decisionReason: "Regra interna da escola", createdAt: "2026-12-01T12:00:00.000Z" };

describe("D180 holder states under a locked slot", () => {
  it("eligible: the button", () => {
    expect(render(release({}))).toContain("Pedir para liberar a vaga");
  });

  it("a request waiting on another slot, the limit and the wait after a removal", () => {
    const pending = render(release({ eligibility: { kind: "request_pending" } }));
    expect(pending).toContain("Você já tem um pedido em análise. Espere a resposta para pedir outra vaga.");
    expect(pending).not.toContain("Pedir para liberar a vaga");
    expect(render(release({ eligibility: { kind: "limit_reached", from: "2027-03-05T12:00:00.000Z" } }))).toContain("O próximo pedido pode ser feito a partir de 05/03/2027.");
    expect(render(release({ eligibility: { kind: "too_soon", from: "2027-01-10T12:00:00.000Z", after: "removal" } }))).toContain("Você pode pedir para liberar esta vaga a partir de 10/01/2027.");
  });

  it("after a refusal: the badge and the reason stay, then the new date, then the button", () => {
    const soon = render(release({ request: REFUSED, eligibility: { kind: "too_soon", from: "2026-12-20T12:00:00.000Z", after: "refusal" } }));
    expect(soon).toContain("Pedido recusado");
    expect(soon).toContain("Motivo da recusa: Regra interna da escola");
    expect(soon).toContain("Você pode pedir de novo a partir de 20/12/2026.");
    expect(soon).not.toContain("Pedir para liberar a vaga");
    const again = render(release({ request: REFUSED }));
    expect(again).toContain("Pedido recusado");
    expect(again).toContain("Pedir para liberar a vaga");
  });

  it("no date is promised when the slot frees itself first; a pending request of this slot shows no extra text", () => {
    expect(render(release({ eligibility: { kind: "too_soon", from: null, after: "removal" } }))).toContain("libera sozinha");
    const own = render(release({ request: { ...REFUSED, status: "pending", decisionReason: null }, eligibility: { kind: "request_pending" } }));
    expect(own).toContain("Pedido em análise");
    expect(own).not.toContain("Espere a resposta");
  });
});

describe("D180 rules form", () => {
  it("shows the switch, the two lists with the saved values and Salvar; the reason only for the super admin", () => {
    const rules = { enabled: true, waitDays: 15, limitMonths: 3 };
    const school = renderToStaticMarkup(<SlotRequestsSwitch rules={rules} action={action} />);
    expect(school).toContain("Espera para pedir");
    expect(school).toContain("Limite de liberações");
    expect(school).toContain("15 dias");
    expect(school).toContain("1 a cada 3 meses");
    expect(school).toContain("Salvar");
    expect(school).not.toContain('name="reason"');
    const platform = renderToStaticMarkup(<SlotRequestsSwitch rules={rules} action={action} schoolId="22222222-2222-4222-8222-222222222222" />);
    expect(platform).toContain('name="reason"');
    expect(platform).toContain('name="schoolId"');
  });
});
