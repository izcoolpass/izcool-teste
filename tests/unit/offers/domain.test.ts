import { describe, expect, it } from "vitest";
import { benefitInput, forcedLimit, localMinutes, narrowsTheWeek } from "@/modules/offers/domain/benefit";
import { dateTimeLabel, discountLabel, limitLabel, offerTiming, scheduleLabel } from "@/modules/offers/domain/describe";
import { refusalOf } from "@/modules/offers/infrastructure/pg-errors";

const form = (extra: Record<string, string> = {}) => ({
  partnershipId: "", title: "  20%   no cardápio ", description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20", audience: "alunos,funcionarios,dependentes_alunos,dependentes_funcionarios",
  limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "0,1,2,3,4,5,6", validFromTime: "", validToTime: "", startsAt: "", endsAt: "", maxRedemptions: "",
  ...extra,
});
const fields = (extra: Record<string, string>) => {
  const parsed = benefitInput.safeParse(form(extra));
  return parsed.success ? null : Object.keys(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), true]))).sort();
};

describe("offer input (US7.1)", () => {
  it("normalizes a valid permanent offer", () => {
    const parsed = benefitInput.parse(form({ discountValue: "12,5", validFromTime: "11:00", validToTime: "15:00", weekdays: "5,1,3,1" }));
    expect(parsed).toMatchObject({
      title: "20% no cardápio", offerType: "permanente", discountType: "percent", discountValue: "12.50", limitRule: "per_day", limitQty: 1,
      validWeekdays: [1, 3, 5], validFromTime: "11:00", validToTime: "15:00", startsAtLocal: null, maxRedemptions: null, partnershipId: null,
    });
  });

  it("reads reais for a fixed discount and nothing for a gift or combo", () => {
    expect(benefitInput.parse(form({ discountType: "fixed", discountValue: "R$ 1.234,50" })).discountValue).toBe("1234.50");
    expect(benefitInput.parse(form({ discountType: "gift", discountValue: "999" })).discountValue).toBeNull();
    expect(fields({ discountType: "percent", discountValue: "0" })).toEqual(["discountValue"]);
    expect(fields({ discountType: "percent", discountValue: "101" })).toEqual(["discountValue"]);
    expect(fields({ discountType: "fixed", discountValue: "0" })).toEqual(["discountValue"]);
    expect(fields({ discountType: "fixed", discountValue: "100.000,01" })).toEqual(["discountValue"]);
    expect(fields({ discountType: "percent", discountValue: "" })).toEqual(["discountValue"]);
  });

  it("a birthday or first-visit offer carries its fixed limit whatever the form sent", () => {
    expect(forcedLimit("permanente")).toBeNull();
    expect(benefitInput.parse(form({ offerType: "aniversario", limitRule: "per_day", limitQty: "9", limitScope: "family" }))).toMatchObject({ limitRule: "per_year", limitQty: 1, limitScope: "member" });
    expect(benefitInput.parse(form({ offerType: "primeira_visita", limitRule: "", limitScope: "", limitQty: "" }))).toMatchObject({ limitRule: "once_ever", limitQty: 1, limitScope: "member" });
  });

  it("the other types need their own limit, and a cooldown or a pool needs its number", () => {
    expect(fields({ limitRule: "", limitScope: "" })).toEqual(["limitRule", "limitScope"]);
    expect(fields({ limitRule: "cooldown", cooldownHours: "" })).toEqual(["cooldownHours"]);
    expect(fields({ limitRule: "cooldown", cooldownHours: "9000" })).toEqual(["cooldownHours"]);
    expect(benefitInput.parse(form({ limitRule: "cooldown", cooldownHours: "24" })).cooldownHours).toBe(24);
    expect(fields({ limitRule: "total_pool", maxRedemptions: "" })).toEqual(["maxRedemptions"]);
    expect(benefitInput.parse(form({ limitRule: "total_pool", maxRedemptions: "50" })).maxRedemptions).toBe(50);
    expect(fields({ limitQty: "0" })).toEqual(["limitQty"]);
    expect(fields({ limitQty: "1000" })).toEqual(["limitQty"]);
    expect(benefitInput.parse(form({ limitRule: "unlimited", limitQty: "abc" })).limitQty).toBe(1);
  });

  it("a flash offer needs both ends, ends after it starts and lasts at most 14 days", () => {
    expect(fields({ offerType: "relampago" })).toEqual(["endsAt", "startsAt"]);
    expect(benefitInput.parse(form({ offerType: "relampago", startsAt: "2030-06-10T09:00", endsAt: "2030-06-24T09:00" })).endsAtLocal).toBe("2030-06-24T09:00");
    expect(fields({ offerType: "relampago", startsAt: "2030-06-10T09:00", endsAt: "2030-06-24T09:01" })).toEqual(["endsAt"]);
    expect(fields({ offerType: "relampago", startsAt: "2030-06-10T09:00", endsAt: "2030-06-10T09:00" })).toEqual(["endsAt"]);
    expect(fields({ startsAt: "2030-02-31T09:00" })).toEqual(["startsAt"]);
    expect(fields({ endsAt: "amanhã" })).toEqual(["endsAt"]);
    expect(localMinutes("2030-06-10T09:00")).toBe(localMinutes("2030-06-10T08:00")! + 60);
  });

  it("weekdays and the time window are checked", () => {
    expect(fields({ weekdays: "" })).toEqual(["weekdays"]);
    expect(fields({ weekdays: "1,9" })).toEqual(["weekdays"]);
    expect(fields({ validFromTime: "11:00", validToTime: "" })).toEqual(["validFromTime"]);
    expect(fields({ validFromTime: "15:00", validToTime: "11:00" })).toEqual(["validToTime"]);
    expect(fields({ validFromTime: "25:00", validToTime: "26:00" })).toEqual(["validFromTime"]);
  });

  it("titles are one clean line and unknown types are refused", () => {
    expect(fields({ title: "ab" })).toEqual(["title"]);
    expect(fields({ title: "x".repeat(81) })).toEqual(["title"]);
    expect(fields({ offerType: "sorteio" })).toEqual(["offerType"]);
    expect(benefitInput.parse(form({ title: "Café‮​ com bolo" })).title).toBe("Café com bolo");
    expect(fields({ description: "x".repeat(601) })).toEqual(["description"]);
    expect(fields({ terms: "x".repeat(1001) })).toEqual(["terms"]);
  });
});

describe("the five newer types (D149)", () => {
  const event = { offerType: "evento", startsAt: "2030-02-02T08:00", endsAt: "2030-02-10T22:00" };

  it("evento needs both ends, the end after the start, and at most 31 days", () => {
    expect(fields({ offerType: "evento" })).toEqual(["endsAt", "startsAt"]);
    expect(benefitInput.parse(form(event))).toMatchObject({ offerType: "evento", startsAtLocal: "2030-02-02T08:00", endsAtLocal: "2030-02-10T22:00" });
    expect(fields({ ...event, endsAt: "2030-02-02T08:00" })).toEqual(["endsAt"]);
    expect(fields({ ...event, endsAt: "2030-03-05T08:00" })).toBeNull(); // 31 days exactly
    expect(fields({ ...event, endsAt: "2030-03-05T08:01" })).toEqual(["endsAt"]);
  });

  it("estoque_limitado needs a stock of 1 to 10.000", () => {
    const stock = { offerType: "estoque_limitado" };
    expect(fields(stock)).toEqual(["maxRedemptions"]);
    expect(fields({ ...stock, maxRedemptions: "0" })).toEqual(["maxRedemptions"]);
    expect(fields({ ...stock, maxRedemptions: "10001" })).toEqual(["maxRedemptions"]);
    expect(benefitInput.parse(form({ ...stock, maxRedemptions: "10000" })).maxRedemptions).toBe(10_000);
    expect(benefitInput.parse(form({ ...stock, maxRedemptions: "50" })).maxRedemptions).toBe(50);
  });

  it("reconquista needs winback days from 30 to 180, and no other type keeps them", () => {
    const winback = { offerType: "reconquista" };
    expect(fields(winback)).toEqual(["winbackDays"]);
    expect(fields({ ...winback, winbackDays: "29" })).toEqual(["winbackDays"]);
    expect(fields({ ...winback, winbackDays: "181" })).toEqual(["winbackDays"]);
    expect(benefitInput.parse(form({ ...winback, winbackDays: "30" })).winbackDays).toBe(30);
    expect(benefitInput.parse(form({ ...winback, winbackDays: "180" })).winbackDays).toBe(180);
    expect(benefitInput.parse(form({ winbackDays: "60" })).winbackDays).toBeNull();
  });

  it("horario_morto must narrow the week, the day, or both", () => {
    const dead = { offerType: "horario_morto" };
    expect(fields(dead)).toEqual(["weekdays"]);
    expect(benefitInput.parse(form({ ...dead, weekdays: "1,2,3" })).validWeekdays).toEqual([1, 2, 3]);
    expect(benefitInput.parse(form({ ...dead, validFromTime: "14:00", validToTime: "17:00" })).validFromTime).toBe("14:00");
    expect(narrowsTheWeek([0, 1, 2, 3, 4, 5, 6], null)).toBe(false);
    expect(narrowsTheWeek([0, 1, 2, 3, 4, 5, 6], "14:00")).toBe(true);
    expect(narrowsTheWeek([1], null)).toBe(true);
  });

  it("notifyMembers is kept only for horario_morto", () => {
    expect(benefitInput.parse(form({ offerType: "horario_morto", weekdays: "2", notifyMembers: "on" })).notifyMembers).toBe(true);
    expect(benefitInput.parse(form({ offerType: "horario_morto", weekdays: "2" })).notifyMembers).toBe(false);
    expect(benefitInput.parse(form({ notifyMembers: "on" })).notifyMembers).toBe(false);
  });

  it("progressiva needs every 2 to 10 uses and a bigger discount of the same kind", () => {
    const progressive = { offerType: "progressiva", discountValue: "10", progressiveEvery: "5", progressiveDiscountValue: "30" };
    expect(benefitInput.parse(form(progressive))).toMatchObject({ progressiveEvery: 5, progressiveDiscountValue: "30.00", discountValue: "10.00" });
    expect(fields({ ...progressive, progressiveEvery: "1" })).toEqual(["progressiveEvery"]);
    expect(fields({ ...progressive, progressiveEvery: "11" })).toEqual(["progressiveEvery"]);
    expect(fields({ ...progressive, progressiveEvery: "" })).toEqual(["progressiveEvery"]);
    expect(fields({ ...progressive, progressiveDiscountValue: "10" })).toEqual(["progressiveDiscountValue"]);
    expect(fields({ ...progressive, progressiveDiscountValue: "5" })).toEqual(["progressiveDiscountValue"]);
    expect(fields({ ...progressive, progressiveDiscountValue: "101" })).toEqual(["progressiveDiscountValue"]);
    expect(fields({ ...progressive, progressiveDiscountValue: "" })).toEqual(["progressiveDiscountValue"]);
    expect(benefitInput.parse(form({ ...progressive, discountType: "fixed", discountValue: "5,00", progressiveDiscountValue: "R$ 12,50" }))).toMatchObject({ discountValue: "5.00", progressiveDiscountValue: "12.50" });
    expect(fields({ ...progressive, discountType: "fixed", discountValue: "5,00", progressiveDiscountValue: "5,00" })).toEqual(["progressiveDiscountValue"]);
  });

  it("progressiva takes only percent and fixed", () => {
    const progressive = { offerType: "progressiva", progressiveEvery: "3", progressiveDiscountValue: "30" };
    expect(fields({ ...progressive, discountType: "gift", discountValue: "" })).toEqual(["discountType"]);
    expect(fields({ ...progressive, discountType: "combo", discountValue: "" })).toEqual(["discountType"]);
  });

  it("other types carry no progressive fields, whatever the form sent", () => {
    expect(benefitInput.parse(form({ progressiveEvery: "5", progressiveDiscountValue: "30" }))).toMatchObject({ progressiveEvery: null, progressiveDiscountValue: null });
  });
});

describe("how an offer reads", () => {
  it("discounts", () => {
    expect(discountLabel("percent", "20.00")).toBe("20% de desconto");
    expect(discountLabel("percent", "12.50")).toBe("12,5% de desconto");
    expect(discountLabel("fixed", "10.00")).toMatch(/^R\$\s10,00 de desconto$/);
    expect(discountLabel("gift", null)).toBe("Brinde");
    expect(discountLabel("combo", null)).toBe("Combo especial");
  });

  it("limits", () => {
    expect(limitLabel("per_day", 1, "member", null, null)).toBe("1 uso por dia por pessoa");
    expect(limitLabel("per_month", 3, "family", null, null)).toBe("3 usos por mês por família");
    expect(limitLabel("once_ever", 1, "member", null, null)).toBe("Uso único por pessoa");
    expect(limitLabel("cooldown", 1, "member", 24, null)).toBe("1 uso a cada 24 horas por pessoa");
    expect(limitLabel("total_pool", 1, "member", null, 1500)).toBe("Enquanto durarem os 1.500 usos");
    expect(limitLabel("unlimited", 1, "member", null, null)).toBe("Sem limite de uso");
  });

  it("schedules", () => {
    expect(scheduleLabel([0, 1, 2, 3, 4, 5, 6], null, null)).toBe("Todos os dias");
    expect(scheduleLabel([1, 2, 3, 4, 5], "11:00", "15:30")).toBe("Seg a Sex, das 11h às 15h30");
    expect(scheduleLabel([1, 3, 5], null, null)).toBe("Seg, Qua e Sex");
    expect(scheduleLabel([6], "10:00", "12:00")).toBe("Sáb, das 10h às 12h");
    expect(scheduleLabel([0, 6], null, null)).toBe("Dom e Sáb");
  });

  it("dates are shown in the school's zone, with the year only when it is not the current one", () => {
    const now = new Date("2030-06-01T12:00:00Z");
    expect(dateTimeLabel("2030-06-10T12:00:00Z", "America/Sao_Paulo", now)).toBe("10/06, 9h");
    expect(dateTimeLabel("2031-01-02T02:30:00Z", "America/Sao_Paulo", now)).toBe("01/01/2031, 23h30");
  });

  it("timing", () => {
    const now = new Date("2030-06-10T12:00:00Z");
    expect(offerTiming(null, null, now)).toBe("live");
    expect(offerTiming("2030-06-11T00:00:00Z", "2030-06-12T00:00:00Z", now)).toBe("scheduled");
    expect(offerTiming("2030-06-01T00:00:00Z", "2030-06-10T11:59:59Z", now)).toBe("ended");
    expect(offerTiming("2030-06-01T00:00:00Z", "2030-06-12T00:00:00Z", now)).toBe("live");
  });
});

describe("database refusals", () => {
  it("maps the trigger hints, with the cap when there is one, and ignores everything else", () => {
    expect(refusalOf({ code: "P0001", hint: "monthly_promo_cap", message: "monthly promotion cap reached (4)" })).toEqual({ refused: "monthly_cap", cap: 4 });
    expect(refusalOf({ cause: { code: "P0001", hint: "flash_too_long" } })).toEqual({ refused: "flash_too_long" });
    expect(refusalOf({ code: "P0001", hint: "offer_type_fixed" })).toEqual({ refused: "offer_type_fixed" });
    expect(refusalOf({ code: "P0001", hint: "event_too_long" })).toEqual({ refused: "event_too_long" });
    expect(refusalOf({ code: "P0001", hint: "event_in_past" })).toEqual({ refused: "event_in_past" });
    expect(refusalOf({ code: "P0001", hint: "offer_type_unavailable" })).toBeNull();
    expect(refusalOf({ code: "P0001", hint: "constructor" })).toBeNull();
    expect(refusalOf({ code: "42501", hint: "flash_too_long" })).toBeNull();
    expect(refusalOf(new Error("boom"))).toBeNull();
  });
});
