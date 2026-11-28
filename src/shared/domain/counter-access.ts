/**
 * D139 — the counter link and the attendant's personal code. Pure: the randomness is injected, so the
 * infrastructure uses node's `crypto.randomInt` and tests use a fixed sequence.
 *
 * Both codes use one alphabet without 0, o, 1 and l (they are copied by hand and read aloud):
 * 24 letters + 8 digits = 32 symbols = 5 bits each. The link has 10 (50 bits), the personal code 8 (40 bits).
 */
export const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export const LINK_CODE_LENGTH = 10;
export const ACCESS_CODE_LENGTH = 8;

/** `randomInt(n)` returns a uniform integer in `[0, n)`. */
export type RandomInt = (maxExclusive: number) => number;

function randomCode(length: number, randomInt: RandomInt): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export const newLinkCode = (randomInt: RandomInt): string => randomCode(LINK_CODE_LENGTH, randomInt);
export const newAccessCode = (randomInt: RandomInt): string => randomCode(ACCESS_CODE_LENGTH, randomInt);

const LINK_CODE = new RegExp(`^[${CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`);
/** The link code as it sits in the URL (lowercase, nothing else); false for anything else. */
export const isLinkCode = (value: string): boolean => LINK_CODE.test(value);

/** `XXXX-XXXX`, the way the owner reads the code out. */
export function formatAccessCode(normalised: string): string {
  return `${normalised.slice(0, 4)}-${normalised.slice(4)}`.toUpperCase();
}

/**
 * What the attendant typed → the code as stored: letters in either case, with or without the dash or
 * spaces. Null when it cannot be a code (wrong length or a symbol outside the alphabet), so a typo
 * never counts as a guess.
 */
export function normaliseAccessCode(raw: string): string | null {
  const value = raw.toLowerCase().replace(/[\s-]/g, "");
  return value.length === ACCESS_CODE_LENGTH && [...value].every((c) => CODE_ALPHABET.includes(c)) ? value : null;
}

/** A device stays released 30 days after its last use (a shift, or an action inside one). */
export const DEVICE_TTL_DAYS = 30;
export const DEVICE_TTL_MS = DEVICE_TTL_DAYS * 24 * 60 * 60_000;

export function deviceExpired(lastUsedAt: number, now: number): boolean {
  return now - lastUsedAt > DEVICE_TTL_MS;
}

/**
 * "Chrome · Android" from a user agent: only what the owner needs to tell two devices apart, never
 * the raw string. Order matters (Edge and Opera also say "Chrome"; iOS Chrome says "CriOS").
 */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const system = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : null;
  return system ? `${browser} · ${system}` : browser;
}
