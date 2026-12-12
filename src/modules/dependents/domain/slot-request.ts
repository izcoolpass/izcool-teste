import { z } from "zod";
import { MAX_SLOTS, SWITCH_REASON_MAX, SWITCH_REASON_MIN } from "./dependent";

/**
 * D160 — a holder asks the institution to free a slot still locked after a removal (D10). Pure rules: the
 * institution must allow it, the slot must be locked and empty, the removal must be 30 days old or more,
 * and each lock gets at most one request (pending or decided). The database repeats the structural parts
 * (one request per lock, one pending request per slot, the reason lengths).
 */

export const SLOT_REQUEST_WAIT_DAYS = 30;
export const SLOT_REQUEST_REASON_MIN = 10;
export const SLOT_REQUEST_REASON_MAX = 500;
export const SLOT_DECISION_REASON_MIN = 10;
export const SLOT_DECISION_REASON_MAX = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the database says about one slot of the holder. Instants are ISO 8601 (UTC). */
export interface SlotLockFacts {
  /** The institution's switch (default off). */
  switchOn: boolean;
  /** A pending or approved dependent sits in the slot. */
  live: boolean;
  /** The end of the D10 lock when it is still running, else null. */
  lockedUntil: string | null;
  /** When the last dependent of the slot was removed; null when nobody was. */
  removedAt: string | null;
  /** A request already exists for THIS lock (pending, approved or refused). */
  alreadyRequested: boolean;
}

export type SlotRequestEligibility =
  | { kind: "eligible" }
  | { kind: "switch_off" }
  /** Free, occupied, or locked without a removal: nothing to ask. */
  | { kind: "not_locked" }
  /** The 30 days after the removal are not over: `from` = the first instant the request is allowed. */
  | { kind: "too_soon"; from: string }
  | { kind: "already_requested" };

export function slotRequestEligibility(facts: SlotLockFacts, now: string): SlotRequestEligibility {
  if (!facts.switchOn) return { kind: "switch_off" };
  const nowMs = Date.parse(now);
  if (facts.live || !facts.lockedUntil || Date.parse(facts.lockedUntil) <= nowMs || !facts.removedAt) return { kind: "not_locked" };
  if (facts.alreadyRequested) return { kind: "already_requested" };
  const from = Date.parse(facts.removedAt) + SLOT_REQUEST_WAIT_DAYS * DAY_MS;
  if (nowMs < from) return { kind: "too_soon", from: new Date(from).toISOString() };
  return { kind: "eligible" };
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

/** The institution's admin turns the request form on or off for their own school (the school comes from the profile). */
export const schoolSlotSwitchInput = z.object({ enabled: enabledField });

/** The super admin turns it on or off for any institution, with a reason (support edit, D144 pattern). */
export const platformSlotSwitchInput = z.object({
  schoolId: z.uuid(),
  enabled: enabledField,
  reason: z.string().trim().min(SWITCH_REASON_MIN, `Explique o motivo (mínimo ${SWITCH_REASON_MIN} caracteres).`).max(SWITCH_REASON_MAX, `Use no máximo ${SWITCH_REASON_MAX} caracteres.`),
});

export const historyPageInput = z.object({ page: z.coerce.number().int().min(1).max(1000).catch(1) });
export const HISTORY_PAGE_SIZE = 20;
