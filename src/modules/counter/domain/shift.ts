/**
 * An attendant's shift (US8.1, D14): opened with the PIN on the store's own logged-in device, kept
 * in a signed cookie. It ends 30 minutes after the last action or 12 hours after the PIN, whichever
 * comes first. The cookie only says WHO; the database still checks that the attendant is active.
 */
export const SHIFT_IDLE_MS = 30 * 60_000;
export const SHIFT_MAX_MS = 12 * 60 * 60_000;

/**
 * The shift cookie is scoped to the area it was opened in, and the photo links live UNDER that path: a
 * cookie is only sent to URLs inside its path, so a photo served anywhere else would never see the
 * shift. Both come from here so they cannot drift apart (tests/unit/counter/paths.test.ts).
 * The owner's counter lives under /parceiro; the attendant's link (D139) under /balcao/<code>.
 */
export const SHIFT_COOKIE_PATH = "/parceiro";
export const PHOTO_PATH_PREFIX = "/parceiro/balcao/foto";

/** D139 — everything of one counter link lives under its own path: shift cookie, device cookie and photo links. */
export const LINK_BASE_PATH = "/balcao";
export const linkPath = (code: string): string => `${LINK_BASE_PATH}/${code}`;
export const linkPhotoPrefix = (code: string): string => `${linkPath(code)}/foto`;

/**
 * What a shift is bound to: the owner's account (the counter inside the panel) or a released device (the
 * link, D139). `kind:id` on the wire.
 */
export type ShiftOrigin = { kind: "account"; id: string } | { kind: "device"; id: string };

export const sameOrigin = (a: ShiftOrigin, b: ShiftOrigin): boolean => a.kind === b.kind && a.id === b.id;
export const deviceIdOfOrigin = (origin: ShiftOrigin): string | null => (origin.kind === "device" ? origin.id : null);

export interface Shift {
  origin: ShiftOrigin;
  partnerId: string;
  staffId: string;
  /** Epoch ms of the PIN and of the last action. */
  startedAt: number;
  lastAt: number;
}

export function shiftLive(shift: Pick<Shift, "startedAt" | "lastAt">, now: number): boolean {
  return now - shift.lastAt <= SHIFT_IDLE_MS && now - shift.startedAt <= SHIFT_MAX_MS && shift.lastAt >= shift.startedAt && shift.startedAt <= now + 60_000;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = { a: "account", d: "device" } as const;

/** `a:<account id>|partnerId|staffId|startedAt|lastAt` (`d:` for a device). Cookies of the old format fail to decode: a shift lasts at most 12 hours. */
export function encodeShift(s: Shift): string {
  return [`${s.origin.kind === "account" ? "a" : "d"}:${s.origin.id}`, s.partnerId, s.staffId, s.startedAt, s.lastAt].join("|");
}

export function decodeShift(value: string | null): Shift | null {
  const parts = value?.split("|");
  if (!parts || parts.length !== 5) return null;
  const [origin, partnerId, staffId, started, last] = parts as [string, string, string, string, string];
  const [tag, originId, extra] = origin.split(":");
  const startedAt = Number(started);
  const lastAt = Number(last);
  if (extra !== undefined || (tag !== "a" && tag !== "d") || originId === undefined) return null;
  if (![originId, partnerId, staffId].every((id) => UUID.test(id)) || !Number.isSafeInteger(startedAt) || !Number.isSafeInteger(lastAt)) return null;
  return { origin: { kind: KIND[tag], id: originId }, partnerId, staffId, startedAt, lastAt };
}

/** The photo link of a result lives ten minutes (US8.2). */
export const PHOTO_TOKEN_MS = 10 * 60_000;
