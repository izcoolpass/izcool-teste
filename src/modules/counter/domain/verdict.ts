import { audienceGroupOf, type AudienceGroup } from "@/shared/domain/audience";

/**
 * The counter's verdict (D31, D104): a pure function of facts the server read. The attendant's
 * screen never decides anything. The same function runs at lookup (what to show) and at confirm
 * (under a lock on the benefit row), so a verdict that flips in between turns red.
 */

export const DENY_REASONS = [
  "nao_encontrado", "foto_pendente", "dependente_nao_aprovado", "aluno_suspenso", "vinculo_encerrado", "matricula_cancelada", "carteirinha_vencida",
  "escola_inativa", "parceria_encerrada", "promocao_encerrada", "fora_do_horario", "esgotado", "limite_atingido",
  "offline_expired",
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

/** Why a card has no approved photo, as the counter tells the attendant (never the reviewer's reason). */
export type MissingPhoto = "never_sent" | "pending" | "rejected";

export type MemberKind = "student" | "employee" | "dependent";
export type MemberStatus = "active" | "suspended" | "cancelled" | "graduated" | "dismissed";
export type OfferKind = "permanente" | "relampago" | "aniversario" | "primeira_visita" | "evento" | "estoque_limitado" | "reconquista" | "horario_morto" | "progressiva";

/** What stops the CARD itself, whatever the offer. */
export interface CardFacts {
  status: MemberStatus;
  kind: MemberKind;
  /** `valid_until` already passed in the school's own calendar day. */
  expired: boolean;
  /** A current approved photo exists (D08, D89). */
  photoApproved: boolean;
  /** null unless a dependent: the school approved the link (D04). */
  dependentApproved: boolean | null;
  /** null unless a dependent: the holder's own card is active (D18). */
  holderActive: boolean | null;
  schoolActive: boolean;
  partnershipActive: boolean;
  storeActive: boolean;
}

/** Every card-level problem, in the order the attendant is told about them (US8.2). */
export function cardProblems(c: CardFacts): DenyReason[] {
  const out: DenyReason[] = [];
  if (!c.photoApproved) out.push("foto_pendente");
  if (c.kind === "dependent" && c.dependentApproved !== true) out.push("dependente_nao_aprovado");
  if (c.status === "suspended" || (c.kind === "dependent" && c.holderActive === false)) out.push("aluno_suspenso");
  if (c.status === "dismissed" || c.status === "graduated") out.push("vinculo_encerrado");
  if (c.status === "cancelled") out.push("matricula_cancelada");
  if (c.expired) out.push("carteirinha_vencida");
  if (!c.schoolActive) out.push("escola_inativa");
  if (!c.partnershipActive || !c.storeActive) out.push("parceria_encerrada");
  return out;
}

/** The only problems the attendant may waive, once per person whatever the problem (US8.4); D183 added the missing photo. */
export const COURTESY_REASONS = ["foto_pendente", "aluno_suspenso", "carteirinha_vencida"] as const;
export type CourtesyReason = (typeof COURTESY_REASONS)[number];

/** The reason a courtesy would cover, or null when something else (or nothing) stops the card. */
export function courtesyFor(problems: readonly DenyReason[]): CourtesyReason | null {
  if (problems.length === 0 || !problems.every((p) => (COURTESY_REASONS as readonly string[]).includes(p))) return null;
  return problems[0] as CourtesyReason;
}

export type LimitRuleName = "unlimited" | "per_day" | "per_week" | "per_month" | "per_semester" | "per_year" | "once_ever" | "cooldown" | "total_pool";

/** What the offer asks and what the member already used (counted by the database in the school's calendar). */
export interface OfferFacts {
  offerType: OfferKind;
  audience: readonly AudienceGroup[];
  limitRule: LimitRuleName;
  limitQty: number;
  cooldownHours: number | null;
  maxRedemptions: number | null;
  redemptionsCount: number;
  validWeekdays: readonly number[];
  /** Minutes since midnight, e.g. 11:00 → 660; null = all day. */
  fromMinutes: number | null;
  toMinutes: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  /** The school's clock at the moment of the check. */
  local: { weekday: number; minutes: number; birthMonth: boolean };
  /** Uses inside the rule's calendar window (or ever, for once_ever) and the instant that window reopens. */
  usage: { used: number; lastAt: Date | null; windowEndsAt: Date | null };
  /** The member never used any benefit of this store. */
  firstVisit: boolean;
  /** reconquista: days a card must stay away from this store before the offer fits it (D149). */
  winbackDays: number | null;
  /** The card's last approved use at this store, null when it never used it. */
  lastVisitAt: Date | null;
}

/** Why a refusal is more specific than its reason: the attendant reads a sentence for it (messages.ts). */
export type DenyDetail = "birthday" | "first_visit" | { kind: "winback"; days: number };

export type BenefitVerdict = { ok: true } | { ok: false; reason: DenyReason; nextAt: Date | null; detail?: DenyDetail };

/** D167: the card's own group must be one of the offer's. A dependent follows the holder (D144). */
export function audienceFits(audience: OfferFacts["audience"], kind: MemberKind, holderKind: "student" | "employee" | null = null): boolean {
  return audience.includes(audienceGroupOf(kind, holderKind));
}

const refused = (reason: DenyReason, nextAt: Date | null = null, detail?: DenyDetail): BenefitVerdict => ({ ok: false, reason, nextAt, ...(detail ? { detail } : {}) });

const DAY_MS = 86_400_000;

/** reconquista: the card used this store and has been away at least `winbackDays`; otherwise the refusal, with when it starts to fit (null if it never used the store). */
function winbackRefusal(o: OfferFacts, now: Date): BenefitVerdict | null {
  const days = o.winbackDays ?? 0;
  const eligibleAt = o.lastVisitAt && days > 0 ? new Date(o.lastVisitAt.getTime() + days * DAY_MS) : null;
  return eligibleAt && eligibleAt <= now ? null : refused("limite_atingido", eligibleAt, { kind: "winback", days });
}

/**
 * One offer for one card, in the order of the spec (§5.4): ended, outside its dates/days/hours (or not
 * the birthday month), sold out, limit reached (with when it reopens).
 */
export function benefitVerdict(o: OfferFacts, now: Date): BenefitVerdict {
  if (o.endsAt && o.endsAt <= now) return refused("promocao_encerrada");
  if (o.startsAt && o.startsAt > now) return refused("fora_do_horario", o.startsAt);
  if (!o.validWeekdays.includes(o.local.weekday)) return refused("fora_do_horario");
  if (o.fromMinutes !== null && o.toMinutes !== null && (o.local.minutes < o.fromMinutes || o.local.minutes >= o.toMinutes)) return refused("fora_do_horario");
  if (o.offerType === "aniversario" && !o.local.birthMonth) return refused("fora_do_horario", null, "birthday");
  if (o.maxRedemptions !== null && o.redemptionsCount >= o.maxRedemptions) return refused("esgotado");
  if (o.offerType === "primeira_visita" && !o.firstVisit) return refused("limite_atingido", null, "first_visit");
  if (o.offerType === "reconquista") {
    const away = winbackRefusal(o, now);
    if (away) return away;
  }

  switch (o.limitRule) {
    case "unlimited":
    case "total_pool":
      return { ok: true };
    case "once_ever":
      return o.usage.used >= 1 ? refused("limite_atingido") : { ok: true };
    case "cooldown": {
      if (!o.usage.lastAt || o.cooldownHours === null) return { ok: true };
      const next = new Date(o.usage.lastAt.getTime() + o.cooldownHours * 3_600_000);
      return next > now ? refused("limite_atingido", next) : { ok: true };
    }
    default:
      return o.usage.used >= o.limitQty ? refused("limite_atingido", o.usage.windowEndsAt) : { ok: true };
  }
}
