import { z } from "zod";
import { MAX_SLOTS, SWITCH_REASON_MAX, SWITCH_REASON_MIN } from "./dependent";

/**
 * D160/D180 — a holder asks the institution to free a dependent slot still locked after a removal (D10). Pure
 * rules: the institution must allow it; the slot must be locked and empty; the removal (or the last refusal of
 * this lock) must be N days old (7, 15 or 30, the institution picks); the holder has one request waiting at a
 * time and one approved release every M months (1, 3, 6 or 12). A refusal does not use the limit. The database
 * repeats the structural parts (one pending request per holder, the reason lengths, the option checks).
 */

export const SLOT_WAIT_DAYS_OPTIONS = [7, 15, 30] as const;
export const SLOT_WAIT_DAYS_DEFAULT = 7;
export const SLOT_LIMIT_MONTHS_OPTIONS = [1, 3, 6, 12] as const;
export const SLOT_LIMIT_MONTHS_DEFAULT = 6;
export const SLOT_WAIT_LABEL: Record<(typeof SLOT_WAIT_DAYS_OPTIONS)[number], string> = { 7: "7 dias", 15: "15 dias", 30: "30 dias" };
export const SLOT_LIMIT_LABEL: Record<(typeof SLOT_LIMIT_MONTHS_OPTIONS)[number], string> = {
  1: "1 por mês", 3: "1 a cada 3 meses", 6: "1 a cada 6 meses", 12: "1 a cada 12 meses",
};
export const SLOT_REQUEST_REASON_MIN = 10;
export const SLOT_REQUEST_REASON_MAX = 500;
export const SLOT_DECISION_REASON_MIN = 10;
export const SLOT_DECISION_REASON_MAX = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The three settings of one institution (D180). */
export interface SlotRules {
  enabled: boolean;
  waitDays: number;
  limitMonths: number;
}

/** What the database says about one slot of the holder. Instants are ISO 8601 (UTC). */
export interface SlotLockFacts {
  /** The institution's switch (default off). */
  switchOn: boolean;
  /** The institution's wait, in days, after a removal or a refusal. */
  waitDays: number;
  /** A pending or approved dependent sits in the slot. */
  live: boolean;
  /** The end of the D10 lock when it is still running, else null. */
  lockedUntil: string | null;
  /** When the last dependent of the slot was removed; null when nobody was. */
  removedAt: string | null;
  /** This holder has a request waiting, on this or another slot. */
  requestPending: boolean;
  /** When the last request for THIS lock was refused; null when none was. */
  refusedAt: string | null;
  /** The end of the limit after the holder's last approved release (month arithmetic done in SQL); null when no limit runs. */
  limitUntil: string | null;
}

export type SlotRequestEligibility =
  | { kind: "eligible" }
  | { kind: "switch_off" }
  /** Free, occupied, or locked without a removal: nothing to ask. */
  | { kind: "not_locked" }
  | { kind: "request_pending" }
  /** `from` = the first instant a new request is allowed; null when the slot frees itself before. */
  | { kind: "limit_reached"; from: string | null }
  | { kind: "too_soon"; from: string | null; after: "removal" | "refusal" };

export function slotRequestEligibility(facts: SlotLockFacts, now: string): SlotRequestEligibility {
  if (!facts.switchOn) return { kind: "switch_off" };
  const nowMs = Date.parse(now);
  const lockEnd = facts.lockedUntil ? Date.parse(facts.lockedUntil) : 0;
  if (facts.live || lockEnd <= nowMs || !facts.removedAt) return { kind: "not_locked" };
  if (facts.requestPending) return { kind: "request_pending" };
  // A date at or after the end of the lock is no promise: the slot frees itself first.
  const before = (instant: number) => (instant < lockEnd ? new Date(instant).toISOString() : null);
  if (facts.limitUntil && Date.parse(facts.limitUntil) > nowMs) return { kind: "limit_reached", from: before(Date.parse(facts.limitUntil)) };
  const waitMs = facts.waitDays * DAY_MS;
  const afterRemoval = Date.parse(facts.removedAt) + waitMs;
  const afterRefusal = facts.refusedAt ? Date.parse(facts.refusedAt) + waitMs : 0;
  const after = afterRefusal > afterRemoval ? "refusal" : "removal";
  const from = Math.max(afterRemoval, afterRefusal);
  if (nowMs < from) return { kind: "too_soon", from: before(from), after };
  return { kind: "eligible" };
}

/** Why the holder cannot ask yet, in the words shown on the page and in the error; null for the other kinds. `format` turns an instant into dd/mm/aaaa. */
export function slotWaitText(e: SlotRequestEligibility, format: (iso: string) => string): string | null {
  switch (e.kind) {
    case "request_pending":
      return "Você já tem um pedido em análise. Espere a resposta para pedir outra vaga.";
    case "limit_reached":
      return e.from ? `Você já teve uma vaga liberada. O próximo pedido pode ser feito a partir de ${format(e.from)}.` : "Você já teve uma vaga liberada. Esta vaga libera sozinha no fim da trava.";
    case "too_soon":
      if (!e.from) return e.after === "refusal" ? "Esta vaga libera sozinha antes de você poder pedir de novo." : "Esta vaga libera sozinha antes de você poder pedir a liberação.";
      return e.after === "refusal" ? `Você pode pedir de novo a partir de ${format(e.from)}.` : `Você pode pedir para liberar esta vaga a partir de ${format(e.from)}.`;
    default:
      return null;
  }
}

export const requestSlotReleaseInput = z.object({
  slotIndex: z.coerce.number("Escolha a vaga.").int("Escolha a vaga.").min(1, "Escolha a vaga.").max(MAX_SLOTS, "Escolha a vaga."),
  reason: z.string().trim()
    .min(SLOT_REQUEST_REASON_MIN, `Explique o motivo (mínimo ${SLOT_REQUEST_REASON_MIN} caracteres).`)
    .max(SLOT_REQUEST_REASON_MAX, `Use até ${SLOT_REQUEST_REASON_MAX} caracteres.`),
});

/** Approve frees the slot now; reject keeps the lock and needs a reason the holder reads. `schoolId` is read only for the super admin. */
export const decideSlotReleaseInput = z
  .object({
    requestId: z.uuid(),
    schoolId: z.uuid().optional(),
    decision: z.enum(["approve", "reject"], "Escolha liberar ou recusar."),
    reason: z.string().trim().max(SLOT_DECISION_REASON_MAX, `Use até ${SLOT_DECISION_REASON_MAX} caracteres.`).default(""),
  })
  .superRefine((v, ctx) => {
    if (v.decision === "reject" && v.reason.length < SLOT_DECISION_REASON_MIN) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: `Explique o motivo (mínimo ${SLOT_DECISION_REASON_MIN} caracteres).` });
    }
  });

const enabledField = z.enum(["true", "false"]).transform((v) => v === "true");
const pick = (options: readonly number[], message: string) => z.coerce.number(message).refine((n) => options.includes(n), message);
const rulesFields = {
  enabled: enabledField,
  waitDays: pick(SLOT_WAIT_DAYS_OPTIONS, "Escolha a espera."),
  limitMonths: pick(SLOT_LIMIT_MONTHS_OPTIONS, "Escolha o limite."),
};

/** The institution's admin saves the rules of the request form for their own school (the school comes from the profile). */
export const schoolSlotRulesInput = z.object(rulesFields);

/** The super admin saves them for any institution, with a reason (support edit, D144 pattern). */
export const platformSlotRulesInput = z.object({
  schoolId: z.uuid(),
  ...rulesFields,
  reason: z.string().trim().min(SWITCH_REASON_MIN, `Explique o motivo (mínimo ${SWITCH_REASON_MIN} caracteres).`).max(SWITCH_REASON_MAX, `Use no máximo ${SWITCH_REASON_MAX} caracteres.`),
});

export const historyPageInput = z.object({ page: z.coerce.number().int().min(1).max(1000).catch(1) });
export const HISTORY_PAGE_SIZE = 20;
