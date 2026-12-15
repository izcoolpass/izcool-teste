import { AUDIENCE_GROUPS } from "@/shared/domain/audience";
import { describe, expect, it } from "vitest";
import { denyText } from "@/modules/counter/domain/messages";
import { appliedDiscount, progressiveNote } from "@/modules/counter/domain/progressive";
import { computeSaving } from "@/modules/counter/domain/savings";
import { benefitVerdict, type OfferFacts } from "@/modules/counter/domain/verdict";
import { offerRuleLabel } from "@/modules/offers/domain/describe";

/** D149 — the five newer offer types, through the same pure verdict the counter runs at lookup and at confirm. */

const NOW = new Date("2030-06-10T15:00:00Z");
const DAY = 86_400_000;

const offer = (extra: Partial<OfferFacts> = {}): OfferFacts => ({
  offerType: "permanente", audience: AUDIENCE_GROUPS, limitRule: "unlimited", limitQty: 1, cooldownHours: null, maxRedemptions: null, redemptionsCount: 0,
  validWeekdays: [0, 1, 2, 3, 4, 5, 6], fromMinutes: null, toMinutes: null, startsAt: null, endsAt: null,
  local: { weekday: 1, minutes: 12 * 60, birthMonth: false }, usage: { used: 0, lastAt: null, windowEndsAt: null }, firstVisit: false, winbackDays: null, lastVisitAt: null, ...extra,
});

describe("evento: a date window", () => {
  const window = { offerType: "evento", startsAt: new Date("2030-06-05T00:00:00Z"), endsAt: new Date("2030-06-20T00:00:00Z") } as const;

  it("is OK inside the window", () => expect(benefitVerdict(offer(window), NOW)).toEqual({ ok: true }));

  it("before it starts it refuses like a not-started offer, with when it begins", () => {
    const starts = new Date("2030-06-12T00:00:00Z");
    expect(benefitVerdict(offer({ ...window, startsAt: starts }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario", nextAt: starts });
  });

  it("after it ends it refuses like an ended offer", () => {
    expect(benefitVerdict(offer({ ...window, endsAt: new Date("2030-06-10T15:00:00Z") }), NOW)).toMatchObject({ ok: false, reason: "promocao_encerrada" });
  });
});

describe("estoque_limitado: the first N", () => {
  const stock = { offerType: "estoque_limitado", maxRedemptions: 50 } as const;

  it("is OK until the count reaches N, then sold out", () => {
    expect(benefitVerdict(offer({ ...stock, redemptionsCount: 49 }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ ...stock, redemptionsCount: 50 }), NOW)).toMatchObject({ ok: false, reason: "esgotado" });
  });
});

describe("reconquista: a card that has been away", () => {
  const winback = { offerType: "reconquista", winbackDays: 60 } as const;
  const lastSeen = (days: number) => new Date(NOW.getTime() - days * DAY);

  it("a card that never used the store is refused, with no date to wait for", () => {
    expect(benefitVerdict(offer(winback), NOW)).toEqual({ ok: false, reason: "limite_atingido", nextAt: null, detail: { kind: "winback", days: 60 } });
  });

  it("59 days away is refused and says when it starts to fit", () => {
    const refused = benefitVerdict(offer({ ...winback, lastVisitAt: lastSeen(59) }), NOW);
    expect(refused).toMatchObject({ ok: false, reason: "limite_atingido", detail: { kind: "winback", days: 60 } });
    expect(refused.ok ? null : refused.nextAt).toEqual(new Date(lastSeen(59).getTime() + 60 * DAY));
  });

  it("exactly 60 days away is the first day it fits", () => {
    expect(benefitVerdict(offer({ ...winback, lastVisitAt: lastSeen(60) }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ ...winback, lastVisitAt: new Date(lastSeen(60).getTime() + 1) }), NOW)).toMatchObject({ ok: false });
    expect(benefitVerdict(offer({ ...winback, lastVisitAt: lastSeen(200) }), NOW)).toEqual({ ok: true });
  });

  it("the store's own threshold counts: 30 and 180 days", () => {
    expect(benefitVerdict(offer({ offerType: "reconquista", winbackDays: 30, lastVisitAt: lastSeen(30) }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ offerType: "reconquista", winbackDays: 180, lastVisitAt: lastSeen(179) }), NOW)).toMatchObject({ ok: false });
  });

  it("reads in plain Portuguese on the red screen", () => {
    const text = denyText("limite_atingido", { detail: { kind: "winback", days: 60 } });
    expect(text.hint).toContain("Esta oferta é para quem não vem há 60 dias ou mais.");
    const when = denyText("limite_atingido", { detail: { kind: "winback", days: 60 }, nextAt: new Date("2030-06-11T03:00:00Z"), timeZone: "America/Sao_Paulo" });
    expect(when.hint).toContain("Volta a valer em 11/06/2030, 0h.");
  });
});

describe("horario_morto: specific weekdays and hours", () => {
  const dead = { offerType: "horario_morto", validWeekdays: [1, 2, 3], fromMinutes: 14 * 60, toMinutes: 17 * 60 } as const;

  it("is OK on a chosen weekday inside the hours", () => {
    expect(benefitVerdict(offer({ ...dead, local: { weekday: 2, minutes: 15 * 60, birthMonth: false } }), NOW)).toEqual({ ok: true });
  });

  it("refuses on another weekday or outside the hours", () => {
    expect(benefitVerdict(offer({ ...dead, local: { weekday: 5, minutes: 15 * 60, birthMonth: false } }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario" });
    expect(benefitVerdict(offer({ ...dead, local: { weekday: 2, minutes: 17 * 60, birthMonth: false } }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario" });
  });
});

describe("progressiva: every Nth use is bigger", () => {
  const terms = { offerType: "progressiva", discountValue: "10.00", progressiveEvery: 5, progressiveDiscountValue: "30.00" } as const;

  it("the 5th and the 10th use get the bigger value; the others the base one", () => {
    const values = [0, 1, 2, 3, 4, 5, 8, 9].map((previous) => appliedDiscount(terms, previous));
    expect(values.map((v) => v.value)).toEqual(["10.00", "10.00", "10.00", "10.00", "30.00", "10.00", "10.00", "30.00"]);
    expect(values.map((v) => v.nth)).toEqual([1, 2, 3, 4, 5, 6, 9, 10]);
    expect(values.map((v) => v.bigger)).toEqual([false, false, false, false, true, false, false, true]);
  });

  it("other types never get a bigger value, even with stray progressive fields", () => {
    expect(appliedDiscount({ ...terms, offerType: "permanente" }, 4)).toEqual({ value: "10.00", nth: 5, bigger: false });
  });

  it("the saving is computed on the bigger value (percent and fixed)", () => {
    const basis = { purchaseCents: 10_000, avgTicketCents: null } as const;
    expect(computeSaving({ ...basis, discountType: "percent", discountValue: appliedDiscount(terms, 4).value })).toMatchObject({ savedCents: 3000 });
    expect(computeSaving({ ...basis, discountType: "percent", discountValue: appliedDiscount(terms, 3).value })).toMatchObject({ savedCents: 1000 });
    const fixed = { ...terms, discountValue: "5.00", progressiveDiscountValue: "20.00" };
    expect(computeSaving({ ...basis, discountType: "fixed", discountValue: appliedDiscount(fixed, 4).value })).toMatchObject({ savedCents: 2000 });
  });

  it("tells the attendant", () => {
    expect(progressiveNote(5, "percent", "30.00")).toBe("5º uso: desconto maior, 30%");
    expect(progressiveNote(3, "fixed", "20.00")).toMatch(/^3º uso: desconto maior, R\$\s20,00$/);
  });
});

describe("the rule of each type, in words", () => {
  const base = { discountType: "percent", maxRedemptions: null, winbackDays: null, progressiveEvery: null, progressiveDiscountValue: null, startsAt: null, endsAt: null } as const;

  it("reads as the store and the member see it", () => {
    expect(offerRuleLabel({ ...base, offerType: "estoque_limitado", maxRedemptions: 50 }, "America/Sao_Paulo")).toBe("Só os primeiros 50");
    expect(offerRuleLabel({ ...base, offerType: "reconquista", winbackDays: 60 }, "America/Sao_Paulo")).toBe("Para quem não vem há 60 dias ou mais");
    expect(offerRuleLabel({ ...base, offerType: "progressiva", progressiveEvery: 5, progressiveDiscountValue: "30.00" }, "America/Sao_Paulo")).toBe("A cada 5 usos, o próximo tem 30% de desconto");
    expect(offerRuleLabel({ ...base, offerType: "evento", startsAt: "2030-02-02T13:00:00Z", endsAt: "2030-02-10T20:00:00Z" }, "America/Sao_Paulo")).toBe("De 02/02 a 10/02");
    expect(offerRuleLabel({ ...base, offerType: "horario_morto" }, "America/Sao_Paulo")).toBeNull();
    expect(offerRuleLabel({ ...base, offerType: "permanente" }, "America/Sao_Paulo")).toBeNull();
  });
});
