import { decimalStringToCents, formatBrl } from "@/shared/domain/money";
export { dateTimeLabel } from "@/shared/domain/date-time";
import { WEEKDAY_SHORT, type DiscountType, type LimitRule, type LimitScope, type OfferType } from "./types";

/** How an offer reads to people: the same words on the store, school and member screens. */

/** "20% de desconto", "R$ 10,00 de desconto", "Brinde", "Combo". */
export function discountLabel(type: DiscountType, value: string | null): string {
  if (type === "gift") return "Brinde";
  if (type === "combo") return "Combo especial";
  if (value === null) return type === "percent" ? "Desconto" : "Desconto em reais";
  if (type === "percent") return `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% de desconto`;
  return `${formatBrl(decimalStringToCents(value))} de desconto`;
}

const times = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** "1 uso por dia por pessoa", "Uso único", "1 uso a cada 24 horas", "Enquanto durarem os 50 usos". */
export function limitLabel(rule: LimitRule, qty: number, scope: LimitScope, cooldownHours: number | null, maxRedemptions: number | null): string {
  const who = scope === "family" ? " por família" : " por pessoa";
  const uses = times(qty, "uso", "usos");
  switch (rule) {
    case "unlimited": return "Sem limite de uso";
    case "per_day": return `${uses} por dia${who}`;
    case "per_week": return `${uses} por semana${who}`;
    case "per_month": return `${uses} por mês${who}`;
    case "per_semester": return `${uses} por semestre${who}`;
    case "per_year": return `${uses} por ano${who}`;
    case "once_ever": return `Uso único${who}`;
    case "cooldown": return `1 uso a cada ${times(cooldownHours ?? 1, "hora", "horas")}${who}`;
    case "total_pool": return `Enquanto durarem os ${(maxRedemptions ?? 0).toLocaleString("pt-BR")} usos`;
  }
}

const hour = (value: string) => {
  const [h = "0", m = "00"] = value.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
};

/** "Todos os dias", "Seg a Sex", "Seg, Qua e Sex" + "das 11h às 15h". */
export function scheduleLabel(weekdays: readonly number[], from: string | null, to: string | null): string {
  const days = [...weekdays].sort();
  let part: string;
  if (days.length === 7) part = "Todos os dias";
  else if (days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1]! + 1)) part = `${WEEKDAY_SHORT[days[0]!]} a ${WEEKDAY_SHORT[days.at(-1)!]}`;
  else {
    const names = days.map((d) => WEEKDAY_SHORT[d]!);
    part = names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
  }
  return from && to ? `${part}, das ${hour(from)} às ${hour(to)}` : part;
}

const dayMonth = (instant: string, timeZone: string) => new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit" }).format(new Date(instant));

/** What the type itself asks, beyond the limit and the schedule. */
export interface TypeRuleTerms {
  offerType: OfferType;
  discountType: DiscountType;
  maxRedemptions: number | null;
  winbackDays: number | null;
  progressiveEvery: number | null;
  progressiveDiscountValue: string | null;
  startsAt: string | null;
  endsAt: string | null;
}

/**
 * The rule that belongs to the type, in words: "Só os primeiros 50", "Para quem não vem há 60 dias ou mais", "De 02/02 a 10/02",
 * "A cada 5 usos, o próximo tem 30% de desconto". Null when the type adds nothing (the schedule already says it for "horario_morto").
 */
export function offerRuleLabel(o: TypeRuleTerms, timeZone: string): string | null {
  switch (o.offerType) {
    case "estoque_limitado": return o.maxRedemptions === null ? null : `Só os primeiros ${o.maxRedemptions.toLocaleString("pt-BR")}`;
    case "reconquista": return o.winbackDays === null ? null : `Para quem não vem há ${o.winbackDays} dias ou mais`;
    case "evento": return o.startsAt && o.endsAt ? `De ${dayMonth(o.startsAt, timeZone)} a ${dayMonth(o.endsAt, timeZone)}` : null;
    case "progressiva":
      return o.progressiveEvery === null || o.progressiveDiscountValue === null ? null
        : `A cada ${o.progressiveEvery} usos, o próximo tem ${discountLabel(o.discountType, o.progressiveDiscountValue)}`;
    default: return null;
  }
}

/** Where an offer stands today, for the catalog badge. */
export type OfferTiming = "scheduled" | "live" | "ended";
export function offerTiming(startsAt: string | null, endsAt: string | null, now: Date = new Date()): OfferTiming {
  if (endsAt && new Date(endsAt) <= now) return "ended";
  if (startsAt && new Date(startsAt) > now) return "scheduled";
  return "live";
}
