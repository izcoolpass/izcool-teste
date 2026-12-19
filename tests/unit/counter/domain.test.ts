import { AUDIENCE_GROUPS } from "@/shared/domain/audience";
import { describe, expect, it } from "vitest";
import { parseCounterInput } from "@/modules/counter/domain/identifier";
import { denyText } from "@/modules/counter/domain/messages";
import { computeSaving, maxPurchaseCents, parsePurchase, purchaseMissing } from "@/modules/counter/domain/savings";
import { decodeShift, encodeShift, shiftLive, SHIFT_IDLE_MS, SHIFT_MAX_MS, type Shift } from "@/modules/counter/domain/shift";
import { audienceFits, benefitVerdict, cardProblems, courtesyFor, type CardFacts, type OfferFacts } from "@/modules/counter/domain/verdict";

const NOW = new Date("2030-06-10T15:00:00Z");

const card = (extra: Partial<CardFacts> = {}): CardFacts => ({
  status: "active", kind: "student", expired: false, photoApproved: true, dependentApproved: null, holderActive: null, schoolActive: true, partnershipActive: true, storeActive: true, ...extra,
});

const offer = (extra: Partial<OfferFacts> = {}): OfferFacts => ({
  offerType: "permanente", audience: AUDIENCE_GROUPS, limitRule: "per_day", limitQty: 1, cooldownHours: null, maxRedemptions: null, redemptionsCount: 0,
  validWeekdays: [0, 1, 2, 3, 4, 5, 6], fromMinutes: null, toMinutes: null, startsAt: null, endsAt: null,
  local: { weekday: 1, minutes: 12 * 60, birthMonth: false }, usage: { used: 0, lastAt: null, windowEndsAt: null }, firstVisit: false, winbackDays: null, lastVisitAt: null, ...extra,
});

describe("what is typed at the counter (D06)", () => {
  it("reads a CPF with or without the mask and a member code in any case", () => {
    expect(parseCounterInput("529.982.247-25")).toEqual({ kind: "cpf", cpf: "52998224725" });
    expect(parseCounterInput(" 52998224725 ")).toEqual({ kind: "cpf", cpf: "52998224725" });
    expect(parseCounterInput("knn 7f4k2")).toEqual({ kind: "member_code", code: "KNN-7F4K2" });
    expect(parseCounterInput("KNN7F4K2")).toEqual({ kind: "member_code", code: "KNN-7F4K2" });
  });

  it("refuses everything else before any lookup", () => {
    for (const bad of ["", "   ", "123", "111.111.111-11", "529.982.247-26", "KNN-7F4K", "KNN-0O1I1", "x".repeat(41), "529.982.247-25 abc", "<script>"]) {
      expect(parseCounterInput(bad), bad).toBeNull();
    }
  });
});

describe("card-level problems (US8.2, D08, D18)", () => {
  it("a good card has none", () => expect(cardProblems(card())).toEqual([]));

  it("lists every problem in the spec's order", () => {
    expect(cardProblems(card({ photoApproved: false }))).toEqual(["foto_pendente"]);
    expect(cardProblems(card({ status: "suspended" }))).toEqual(["aluno_suspenso"]);
    expect(cardProblems(card({ status: "cancelled" }))).toEqual(["matricula_cancelada"]);
    expect(cardProblems(card({ status: "graduated" }))).toEqual(["vinculo_encerrado"]);
    expect(cardProblems(card({ kind: "employee", status: "dismissed" }))).toEqual(["vinculo_encerrado"]);
    expect(cardProblems(card({ expired: true }))).toEqual(["carteirinha_vencida"]);
    expect(cardProblems(card({ schoolActive: false }))).toEqual(["escola_inativa"]);
    expect(cardProblems(card({ partnershipActive: false }))).toEqual(["parceria_encerrada"]);
    expect(cardProblems(card({ storeActive: false }))).toEqual(["parceria_encerrada"]);
    expect(cardProblems(card({ photoApproved: false, status: "suspended", expired: true, schoolActive: false, storeActive: false }))).toEqual([
      "foto_pendente", "aluno_suspenso", "carteirinha_vencida", "escola_inativa", "parceria_encerrada",
    ]);
  });

  it("a dependent needs the school's approval and an active holder; others ignore both", () => {
    expect(cardProblems(card({ kind: "dependent", dependentApproved: false, holderActive: true }))).toEqual(["dependente_nao_aprovado"]);
    expect(cardProblems(card({ kind: "dependent", dependentApproved: true, holderActive: false }))).toEqual(["aluno_suspenso"]);
    expect(cardProblems(card({ kind: "dependent", dependentApproved: true, holderActive: true }))).toEqual([]);
    expect(cardProblems(card({ kind: "dependent", dependentApproved: null, holderActive: null }))).toEqual(["dependente_nao_aprovado"]);
    expect(cardProblems(card({ dependentApproved: false, holderActive: false }))).toEqual([]);
  });

  it("a courtesy covers a missing photo (D183), suspension and an expired card, alone or together, and nothing else", () => {
    expect(courtesyFor([])).toBeNull();
    expect(courtesyFor(["aluno_suspenso"])).toBe("aluno_suspenso");
    expect(courtesyFor(["carteirinha_vencida"])).toBe("carteirinha_vencida");
    expect(courtesyFor(["aluno_suspenso", "carteirinha_vencida"])).toBe("aluno_suspenso");
    expect(courtesyFor(["foto_pendente"])).toBe("foto_pendente");
    expect(courtesyFor(["foto_pendente", "aluno_suspenso"])).toBe("foto_pendente");
    expect(courtesyFor(["foto_pendente", "matricula_cancelada"])).toBeNull();
    expect(courtesyFor(["matricula_cancelada"])).toBeNull();
    expect(courtesyFor(["escola_inativa"])).toBeNull();
  });

  it("audiences: students and dependents share one, employees the other", () => {
    expect(audienceFits(AUDIENCE_GROUPS, "employee")).toBe(true);
    expect(audienceFits(["alunos", "dependentes_alunos"], "student")).toBe(true);
    expect(audienceFits(["alunos", "dependentes_alunos"], "dependent")).toBe(true);
    expect(audienceFits(["alunos", "dependentes_alunos"], "employee")).toBe(false);
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "employee")).toBe(true);
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "student")).toBe(false);
  });

  it("D167: each group stands alone, so an offer may leave the dependents out or be only for them", () => {
    expect(audienceFits(["alunos"], "dependent", "student")).toBe(false);
    expect(audienceFits(["alunos"], "student")).toBe(true);
    expect(audienceFits(["dependentes_funcionarios"], "dependent", "employee")).toBe(true);
    expect(audienceFits(["dependentes_funcionarios"], "employee")).toBe(false);
  });

  it("D144: a dependent follows the audience of its holder", () => {
    expect(audienceFits(["alunos", "dependentes_alunos"], "dependent", "student")).toBe(true);
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "dependent", "student")).toBe(false);
    expect(audienceFits(["alunos", "dependentes_alunos"], "dependent", "employee")).toBe(false);
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "dependent", "employee")).toBe(true);
    expect(audienceFits(AUDIENCE_GROUPS, "dependent", "employee")).toBe(true);
    expect(audienceFits(AUDIENCE_GROUPS, "dependent", "student")).toBe(true);
    // Unknown holder: the safe side is the student audience, as before.
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "dependent", null)).toBe(false);
    // The holder kind never changes a student or an employee card.
    expect(audienceFits(["funcionarios", "dependentes_funcionarios"], "student", "employee")).toBe(false);
    expect(audienceFits(["alunos", "dependentes_alunos"], "employee", "student")).toBe(false);
  });
});

describe("offer verdict (§5.4)", () => {
  it("an offer with nothing against it is OK", () => expect(benefitVerdict(offer(), NOW)).toEqual({ ok: true }));

  it("ended, not started, wrong weekday, wrong hours", () => {
    expect(benefitVerdict(offer({ endsAt: new Date("2030-06-10T14:59:59Z") }), NOW)).toMatchObject({ ok: false, reason: "promocao_encerrada" });
    const starts = new Date("2030-06-11T00:00:00Z");
    expect(benefitVerdict(offer({ startsAt: starts }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario", nextAt: starts });
    expect(benefitVerdict(offer({ validWeekdays: [2, 3] }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario" });
    expect(benefitVerdict(offer({ fromMinutes: 660, toMinutes: 900 }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ fromMinutes: 13 * 60, toMinutes: 15 * 60 }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario" });
    expect(benefitVerdict(offer({ fromMinutes: 600, toMinutes: 12 * 60 }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario" }); // the end is exclusive
  });

  it("birthday offers need the birth month; first-visit offers need no earlier use at the store", () => {
    expect(benefitVerdict(offer({ offerType: "aniversario" }), NOW)).toMatchObject({ ok: false, reason: "fora_do_horario", detail: "birthday" });
    expect(benefitVerdict(offer({ offerType: "aniversario", local: { weekday: 1, minutes: 720, birthMonth: true } }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ offerType: "primeira_visita" }), NOW)).toMatchObject({ ok: false, reason: "limite_atingido", detail: "first_visit" });
    expect(benefitVerdict(offer({ offerType: "primeira_visita", firstVisit: true }), NOW)).toEqual({ ok: true });
  });

  it("a stock is spent when the count reaches it", () => {
    expect(benefitVerdict(offer({ limitRule: "total_pool", maxRedemptions: 5, redemptionsCount: 4 }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ limitRule: "total_pool", maxRedemptions: 5, redemptionsCount: 5 }), NOW)).toMatchObject({ ok: false, reason: "esgotado" });
    expect(benefitVerdict(offer({ maxRedemptions: 1, redemptionsCount: 1 }), NOW)).toMatchObject({ ok: false, reason: "esgotado" });
  });

  it("calendar limits compare the count with the quantity and say when the window reopens", () => {
    const reopens = new Date("2030-06-11T03:00:00Z");
    expect(benefitVerdict(offer({ limitQty: 2, usage: { used: 1, lastAt: NOW, windowEndsAt: reopens } }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ limitQty: 2, usage: { used: 2, lastAt: NOW, windowEndsAt: reopens } }), NOW)).toMatchObject({ ok: false, reason: "limite_atingido", nextAt: reopens });
    for (const rule of ["per_week", "per_month", "per_semester", "per_year"] as const) {
      expect(benefitVerdict(offer({ limitRule: rule, usage: { used: 1, lastAt: NOW, windowEndsAt: reopens } }), NOW), rule).toMatchObject({ ok: false, reason: "limite_atingido" });
    }
  });

  it("once-ever, cooldown and unlimited", () => {
    expect(benefitVerdict(offer({ limitRule: "once_ever", usage: { used: 1, lastAt: NOW, windowEndsAt: null } }), NOW)).toMatchObject({ ok: false, nextAt: null });
    expect(benefitVerdict(offer({ limitRule: "once_ever" }), NOW)).toEqual({ ok: true });
    const used = new Date("2030-06-10T10:00:00Z");
    const cooling = benefitVerdict(offer({ limitRule: "cooldown", cooldownHours: 8, usage: { used: 1, lastAt: used, windowEndsAt: null } }), NOW);
    expect(cooling).toMatchObject({ ok: false, reason: "limite_atingido", nextAt: new Date("2030-06-10T18:00:00Z") });
    expect(benefitVerdict(offer({ limitRule: "cooldown", cooldownHours: 5, usage: { used: 1, lastAt: used, windowEndsAt: null } }), NOW)).toEqual({ ok: true });
    expect(benefitVerdict(offer({ limitRule: "unlimited", usage: { used: 99, lastAt: NOW, windowEndsAt: null } }), NOW)).toEqual({ ok: true });
  });

  it("the first failing check wins: ended before hours before stock before limit", () => {
    const all = offer({ endsAt: new Date("2030-06-01T00:00:00Z"), validWeekdays: [3], maxRedemptions: 1, redemptionsCount: 1, usage: { used: 5, lastAt: NOW, windowEndsAt: null } });
    expect(benefitVerdict(all, NOW)).toMatchObject({ reason: "promocao_encerrada" });
    expect(benefitVerdict({ ...all, endsAt: null }, NOW)).toMatchObject({ reason: "fora_do_horario" });
    expect(benefitVerdict({ ...all, endsAt: null, validWeekdays: [1] }, NOW)).toMatchObject({ reason: "esgotado" });
    expect(benefitVerdict({ ...all, endsAt: null, validWeekdays: [1], maxRedemptions: null }, NOW)).toMatchObject({ reason: "limite_atingido" });
  });
});

describe("what a use saved (D15, D104)", () => {
  const base = { avgTicketCents: 5000, purchaseCents: null };

  it("a percentage applies to the typed purchase, else to the average ticket", () => {
    expect(computeSaving({ ...base, discountType: "percent", discountValue: "20.00" })).toEqual({ savedCents: 1000, baseCents: 5000, mode: "estimated" });
    expect(computeSaving({ ...base, purchaseCents: 8050, discountType: "percent", discountValue: "12.50" })).toEqual({ savedCents: 1006, baseCents: 8050, mode: "real" });
  });

  it("a fixed amount never exceeds the base", () => {
    expect(computeSaving({ ...base, discountType: "fixed", discountValue: "15.00" })).toMatchObject({ savedCents: 1500 });
    expect(computeSaving({ ...base, purchaseCents: 1000, discountType: "fixed", discountValue: "15.00" })).toMatchObject({ savedCents: 1000 });
    expect(computeSaving({ ...base, discountType: "fixed", discountValue: "80.00" })).toMatchObject({ savedCents: 5000 });
  });

  it("a gift or combo is counted, not valued; with no base nothing is invented", () => {
    expect(computeSaving({ ...base, discountType: "gift", discountValue: null }).savedCents).toBe(0);
    expect(computeSaving({ ...base, discountType: "combo", discountValue: null }).savedCents).toBe(0);
    expect(computeSaving({ avgTicketCents: null, purchaseCents: null, discountType: "percent", discountValue: "20.00" })).toEqual({ savedCents: 0, baseCents: null, mode: "estimated" });
    expect(computeSaving({ avgTicketCents: 0, purchaseCents: 0, discountType: "percent", discountValue: "20.00" }).savedCents).toBe(0);
  });

  it("parses what the attendant types and caps it", () => {
    expect(parsePurchase("")).toBeNull();
    expect(parsePurchase("R$ 1.234,56")).toBe(123456);
    expect(parsePurchase("45,9")).toBe(4590);
    expect(parsePurchase("12")).toBe(1200);
    for (const bad of ["abc", "-5", "1,234", "1.23", "12,345", "1e3"]) expect(parsePurchase(bad), bad).toBe("invalid");
    expect(maxPurchaseCents(5000)).toBe(500_000);
    expect(maxPurchaseCents(100_000)).toBe(1_000_000);
    expect(maxPurchaseCents(null)).toBe(500_000);
  });
});

describe("the purchase in real mode (D15)", () => {
  it("nothing typed, or a typed zero, is a missing purchase; any positive amount is not", () => {
    expect(purchaseMissing("real", null)).toBe(true);
    expect(purchaseMissing("real", parsePurchase("0") as number)).toBe(true);
    expect(purchaseMissing("real", parsePurchase("0,00") as number)).toBe(true);
    expect(purchaseMissing("real", 1)).toBe(false);
    expect(purchaseMissing("estimated", null)).toBe(false);
    expect(purchaseMissing("estimated", 0)).toBe(false);
  });
});

describe("the shift (US8.1)", () => {
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"] as const;
  const shift = (startedAt: number, lastAt: number): Shift => ({ origin: { kind: "account", id: ids[0] }, partnerId: ids[1], staffId: ids[2], startedAt, lastAt });

  it("ends after 30 idle minutes or 12 hours in total", () => {
    const t0 = 1_900_000_000_000;
    expect(shiftLive(shift(t0, t0), t0 + SHIFT_IDLE_MS)).toBe(true);
    expect(shiftLive(shift(t0, t0), t0 + SHIFT_IDLE_MS + 1)).toBe(false);
    expect(shiftLive(shift(t0, t0 + SHIFT_MAX_MS - 1000), t0 + SHIFT_MAX_MS)).toBe(true);
    expect(shiftLive(shift(t0, t0 + SHIFT_MAX_MS), t0 + SHIFT_MAX_MS + 1)).toBe(false);
    expect(shiftLive(shift(t0 + 10, t0), t0 + 20)).toBe(false); // activity before the start
    expect(shiftLive(shift(t0 + 10 * 60_000, t0 + 10 * 60_000), t0)).toBe(false); // a start in the future
  });

  it("round-trips and refuses anything malformed", () => {
    const s = shift(1_900_000_000_000, 1_900_000_060_000);
    expect(decodeShift(encodeShift(s))).toEqual(s);
    for (const bad of [null, "", "a|b", `a:${ids[0]}|${ids[1]}|${ids[2]}|x|1`, `a:nao-uuid|${ids[1]}|${ids[2]}|1|2`, `a:${ids[0]}|${ids[1]}|${ids[2]}|1|2|3`, `${ids[0]}|${ids[1]}|${ids[2]}|1|2`, `x:${ids[0]}|${ids[1]}|${ids[2]}|1|2`, `a:b:${ids[0]}|${ids[1]}|${ids[2]}|1|2`]) expect(decodeShift(bad), String(bad)).toBeNull();
  });
});

describe("what the red screen says (§5.5)", () => {
  it("every refusal has a plain title and points at the school, never at the person", () => {
    expect(denyText("matricula_cancelada")).toEqual({ title: "Matrícula cancelada", hint: "Não conceder o desconto. A instituição resolve com a pessoa." });
    expect(denyText("nao_encontrado").title).toBe("Cadastro não encontrado");
    expect(denyText("foto_pendente").hint).toContain("instituição aprova");
  });

  it("says when a limit reopens, in the school's clock, and explains birthday and first-visit refusals", () => {
    const next = new Date("2030-06-11T03:00:00Z");
    expect(denyText("limite_atingido", { nextAt: next, timeZone: "America/Sao_Paulo" }).hint).toBe("Não conceder o desconto. Volta a valer em 11/06/2030, 0h.");
    expect(denyText("fora_do_horario", { detail: "birthday" }).title).toBe("Só no mês do aniversário");
    expect(denyText("limite_atingido", { detail: "first_visit" }).title).toBe("Só na primeira visita");
  });
});
