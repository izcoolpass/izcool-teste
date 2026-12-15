import { z } from "zod";
import { AUDIENCE_GROUPS, type AudienceGroup } from "@/shared/domain/audience";
import { parseBrl } from "@/shared/domain/money";
import { singleLineText, stripInvisible } from "@/shared/domain/text";
import {
  DISCOUNT_TYPES, EVENT_MAX_DAYS, FLASH_MAX_DAYS, LIMIT_RULES, LIMIT_SCOPES, OFFER_TYPES, PROGRESSIVE_MAX_EVERY, PROGRESSIVE_MIN_EVERY, STOCK_MAX, WEEKDAYS,
  WINBACK_MAX_DAYS, WINBACK_MIN_DAYS, type DiscountType, type LimitRule, type LimitScope, type OfferType,
} from "./types";

/** US7.1 — what the store owner submits to create or edit an offer. The DB re-checks every rule. */

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutes since the epoch of a "YYYY-MM-DDTHH:mm" wall-clock value, or null when it is not a real date. */
export function localMinutes(value: string): number | null {
  const m = LOCAL_DATE_TIME.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const at = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(at);
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? at / 60_000 : null;
}

/** Limits that come with the offer type, whatever the form sent (DB trigger `offer_limit_fixed`). */
export function forcedLimit(type: OfferType): { limitRule: LimitRule; limitQty: number; limitScope: LimitScope } | null {
  if (type === "aniversario") return { limitRule: "per_year", limitQty: 1, limitScope: "member" };
  if (type === "primeira_visita") return { limitRule: "once_ever", limitQty: 1, limitScope: "member" };
  return null;
}

const optionalBlock = (max: number) =>
  z.string().transform((v) => stripInvisible(v).trim()).pipe(z.string().max(max, `Use até ${max} caracteres.`)).transform((v) => (v === "" ? null : v));

const wholeNumber = (min: number, max: number, message: string) =>
  z.string().trim().regex(/^\d{1,9}$/, message).transform(Number).pipe(z.number().min(min, message).max(max, message));

/** "20" or "12,5" → "20.00" / "12.50" (1 to 100). */
function percent(raw: string): string | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return null;
  const value = Number(`${m[1]}.${m[2] ?? "0"}`);
  return value >= 1 && value <= 100 ? value.toFixed(2) : null;
}

const PERCENT_MESSAGE = "Informe um percentual de 1 a 100.";
const MONEY_MESSAGE = "Informe um valor entre R$ 0,01 e R$ 100.000,00.";

/** The amount of a percent or fixed discount as numeric text ("20.00"), or null when it is not a usable one. */
function amountOf(type: "percent" | "fixed", raw: string): string | null {
  if (type === "percent") return percent(raw);
  const cents = parseBrl(raw);
  return cents === null || cents < 1 || cents > 10_000_000 ? null : (cents / 100).toFixed(2);
}

/** The types that live in a date window, and how long it may be (the DB trigger re-checks the length). */
const WINDOWED = {
  relampago: { a: "Uma oferta relâmpago", the: "A oferta relâmpago", maxDays: FLASH_MAX_DAYS },
  evento: { a: "Um evento", the: "O evento", maxDays: EVENT_MAX_DAYS },
} as const;

/** A "horario_morto" must narrow the week, the day, or both (DB check `benefits_dead_hours`). */
export const narrowsTheWeek = (weekdays: readonly number[], from: string | null): boolean => weekdays.length < 7 || from !== null;

const raw = z.object({
  partnershipId: z.union([z.literal(""), z.uuid()]),
  title: z.string().transform(singleLineText).pipe(z.string().min(3, "Use de 3 a 80 caracteres.").max(80, "Use de 3 a 80 caracteres.")),
  description: optionalBlock(600),
  terms: optionalBlock(1000),
  offerType: z.enum(OFFER_TYPES, { error: "Escolha o tipo da oferta." }),
  discountType: z.enum(DISCOUNT_TYPES, { error: "Escolha o tipo de desconto." }),
  discountValue: z.string(),
  audience: z.string(),
  // Not on the form for the types with a fixed limit: "" then, and the type decides.
  limitRule: z.union([z.literal(""), z.enum(LIMIT_RULES, { error: "Escolha o limite de uso." })]),
  limitQty: z.string(),
  limitScope: z.union([z.literal(""), z.enum(LIMIT_SCOPES, { error: "Escolha por pessoa ou por família." })]),
  cooldownHours: z.string(),
  weekdays: z.string(),
  validFromTime: z.string().trim(),
  validToTime: z.string().trim(),
  startsAt: z.string().trim(),
  endsAt: z.string().trim(),
  maxRedemptions: z.string().trim(),
  // D149: the fields of the five newer types. Missing = "" (a form that does not carry them).
  winbackDays: z.string().trim().default(""),
  progressiveEvery: z.string().trim().default(""),
  progressiveDiscountValue: z.string().default(""),
  notifyMembers: z.string().trim().default(""),
});

export interface BenefitInput {
  partnershipId: string | null;
  title: string;
  description: string | null;
  terms: string | null;
  offerType: OfferType;
  discountType: DiscountType;
  /** Numeric text for the DB ("20.00"), null for a gift or combo. */
  discountValue: string | null;
  /** D167 — at least one group, in the canonical order. */
  audience: AudienceGroup[];
  limitRule: LimitRule;
  limitQty: number;
  limitScope: LimitScope;
  cooldownHours: number | null;
  validWeekdays: number[];
  validFromTime: string | null;
  validToTime: string | null;
  /** Wall-clock values in the SCHOOL's time zone; the DB converts them. */
  startsAtLocal: string | null;
  endsAtLocal: string | null;
  maxRedemptions: number | null;
  /** reconquista: days away before the offer fits a card (30-180); null for every other type. */
  winbackDays: number | null;
  /** progressiva: every Nth use (2-10) gets `progressiveDiscountValue`; both null for every other type. */
  progressiveEvery: number | null;
  progressiveDiscountValue: string | null;
  /** horario_morto: the store asks to warn the members when the offer is published; false for every other type. */
  notifyMembers: boolean;
}

export const benefitInput = raw.transform((v, ctx): BenefitInput => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  const forced = forcedLimit(v.offerType);
  if (!forced && v.limitRule === "") issue("limitRule", "Escolha o limite de uso.");
  if (!forced && v.limitScope === "") issue("limitScope", "Escolha por pessoa ou por família.");
  const limitRule: LimitRule = forced?.limitRule ?? (v.limitRule === "" ? "unlimited" : v.limitRule);
  const limitScope: LimitScope = forced?.limitScope ?? (v.limitScope === "" ? "member" : v.limitScope);

  let limitQty = forced?.limitQty ?? 1;
  if (!forced && limitRule !== "unlimited" && limitRule !== "once_ever") {
    const parsed = wholeNumber(1, 999, "Informe de 1 a 999.").safeParse(v.limitQty === "" ? "1" : v.limitQty);
    if (parsed.success) limitQty = parsed.data;
    else issue("limitQty", "Informe de 1 a 999.");
  }

  let cooldownHours: number | null = null;
  if (limitRule === "cooldown") {
    const parsed = wholeNumber(1, 8760, "Informe de 1 a 8.760 horas.").safeParse(v.cooldownHours);
    if (parsed.success) cooldownHours = parsed.data;
    else issue("cooldownHours", "Informe o intervalo em horas, de 1 a 8.760.");
  }

  const stock = v.offerType === "estoque_limitado";
  const stockMax = stock ? STOCK_MAX : 1_000_000;
  const stockMessage = `Informe de 1 a ${stockMax.toLocaleString("pt-BR")}.`;
  let maxRedemptions: number | null = null;
  if (v.maxRedemptions !== "") {
    const parsed = wholeNumber(1, stockMax, stockMessage).safeParse(v.maxRedemptions);
    if (parsed.success) maxRedemptions = parsed.data;
    else issue("maxRedemptions", stockMessage);
  } else if (stock) {
    issue("maxRedemptions", `Informe quantos usos a oferta tem, de 1 a ${STOCK_MAX.toLocaleString("pt-BR")}.`);
  } else if (limitRule === "total_pool") {
    issue("maxRedemptions", "Informe quantos usos o estoque tem.");
  }

  let discountValue: string | null = null;
  if (v.discountType === "percent" || v.discountType === "fixed") {
    discountValue = amountOf(v.discountType, v.discountValue);
    if (!discountValue) issue("discountValue", v.discountType === "percent" ? PERCENT_MESSAGE : MONEY_MESSAGE);
  }

  let winbackDays: number | null = null;
  if (v.offerType === "reconquista") {
    const message = `Informe de ${WINBACK_MIN_DAYS} a ${WINBACK_MAX_DAYS} dias.`;
    const parsed = wholeNumber(WINBACK_MIN_DAYS, WINBACK_MAX_DAYS, message).safeParse(v.winbackDays);
    if (parsed.success) winbackDays = parsed.data;
    else issue("winbackDays", message);
  }

  let progressiveEvery: number | null = null;
  let progressiveDiscountValue: string | null = null;
  if (v.offerType === "progressiva") {
    const everyMessage = `Informe de ${PROGRESSIVE_MIN_EVERY} a ${PROGRESSIVE_MAX_EVERY} usos.`;
    const every = wholeNumber(PROGRESSIVE_MIN_EVERY, PROGRESSIVE_MAX_EVERY, everyMessage).safeParse(v.progressiveEvery);
    if (every.success) progressiveEvery = every.data;
    else issue("progressiveEvery", everyMessage);
    if (v.discountType !== "percent" && v.discountType !== "fixed") {
      issue("discountType", "A oferta progressiva usa desconto em percentual ou em reais.");
    } else {
      const bigger = amountOf(v.discountType, v.progressiveDiscountValue);
      if (!bigger) issue("progressiveDiscountValue", v.discountType === "percent" ? PERCENT_MESSAGE : MONEY_MESSAGE);
      else if (discountValue !== null && Number(bigger) <= Number(discountValue)) issue("progressiveDiscountValue", "O desconto maior precisa ser maior que o desconto normal.");
      else progressiveDiscountValue = bigger;
    }
  }

  const asked = v.audience.split(",").filter((g) => g !== "");
  const audience = AUDIENCE_GROUPS.filter((g) => asked.includes(g));
  if (audience.length === 0 || asked.some((g) => !(AUDIENCE_GROUPS as readonly string[]).includes(g))) issue("audience", "Escolha ao menos um grupo.");

  const weekdays = [...new Set(v.weekdays.split(",").filter((d) => d !== "").map(Number))].sort();
  if (weekdays.length === 0 || weekdays.some((d) => !(WEEKDAYS as readonly number[]).includes(d))) issue("weekdays", "Escolha ao menos um dia da semana.");

  const from = v.validFromTime;
  const to = v.validToTime;
  if ((from === "") !== (to === "")) issue("validFromTime", "Informe o início e o fim do horário, ou deixe os dois em branco.");
  else if (from !== "" && (!TIME.test(from) || !TIME.test(to))) issue("validFromTime", "Use horários como 11:00 e 15:00.");
  else if (from !== "" && from >= to) issue("validToTime", "O fim do horário precisa ser depois do início.");

  const starts = v.startsAt === "" ? null : localMinutes(v.startsAt);
  const ends = v.endsAt === "" ? null : localMinutes(v.endsAt);
  if (v.startsAt !== "" && starts === null) issue("startsAt", "Informe uma data e hora válidas.");
  if (v.endsAt !== "" && ends === null) issue("endsAt", "Informe uma data e hora válidas.");
  if (starts !== null && ends !== null && starts >= ends) issue("endsAt", "O fim precisa ser depois do início.");
  if (v.offerType === "relampago" || v.offerType === "evento") {
    const w = WINDOWED[v.offerType];
    if (v.startsAt === "") issue("startsAt", `${w.a} precisa de início.`);
    if (v.endsAt === "") issue("endsAt", `${w.a} precisa de fim.`);
    if (starts !== null && ends !== null && ends - starts > w.maxDays * 24 * 60) issue("endsAt", `${w.the} dura no máximo ${w.maxDays} dias.`);
  }
  if (v.offerType === "horario_morto" && !narrowsTheWeek(weekdays, from === "" ? null : from)) {
    issue("weekdays", "Escolha dias específicos da semana ou um horário: uma oferta para todos os dias, o dia inteiro, não é um horário morto.");
  }

  return {
    partnershipId: v.partnershipId === "" ? null : v.partnershipId,
    title: v.title, description: v.description, terms: v.terms, offerType: v.offerType, discountType: v.discountType, discountValue,
    audience, limitRule, limitQty, limitScope, cooldownHours, validWeekdays: weekdays,
    validFromTime: from === "" ? null : from, validToTime: to === "" ? null : to,
    startsAtLocal: v.startsAt === "" ? null : v.startsAt, endsAtLocal: v.endsAt === "" ? null : v.endsAt, maxRedemptions,
    winbackDays, progressiveEvery, progressiveDiscountValue, notifyMembers: v.offerType === "horario_morto" && (v.notifyMembers === "on" || v.notifyMembers === "true"),
  };
});

export const benefitStatusInput = z.object({ benefitId: z.uuid(), status: z.enum(["active", "paused", "archived"]) });
export const reviewBenefitInput = z.object({
  benefitId: z.uuid(),
  decision: z.enum(["approved", "rejected"]),
  note: z.string().transform((v) => stripInvisible(v).trim()).pipe(z.string().max(280, "Use até 280 caracteres.")),
});
