/**
 * Control (Cc) and format (Cf) characters: NUL and other C0/C1 controls, bidi overrides and
 * isolates (U+202A-202E, U+2066-2069), zero-width characters (incl. ZWJ — no Latin name needs it),
 * the soft hyphen and the BOM. They are invisible on screen but survive into the card, CSV files
 * and logs, where they can disguise or reorder text (INPUT-6).
 */
const INVISIBLE = /(?!\n)[\p{Cc}\p{Cf}]/gu;

/** Removes control and format characters, keeping everything else as typed. Line feeds stay: a multi-line text would glue its words together. */
export function stripInvisible(value: string): string {
  return value.replace(INVISIBLE, "");
}

/**
 * One line of free text as the registry stores it — names, courses, cities: line breaks and tabs
 * become spaces, invisible characters go, spaces are collapsed and trimmed.
 */
export function singleLineText(value: string): string {
  return stripInvisible(value.replace(/\s+/g, " ")).replace(/\s+/g, " ").trim();
}
