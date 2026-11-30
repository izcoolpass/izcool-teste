/** The monthly report (D153): which months can be downloaded, how they are named, and when the day-1 notice goes out. */

/** Same zone as REPORT_TIME_ZONE of the tenancy module (a domain file cannot import it). */
const ZONE = "America/Sao_Paulo";
const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;

/** "2026-11". */
export type ReportMonth = string;
export const REPORT_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The current month plus this many complete ones before it. */
export const REPORT_MONTHS_BACK = 12;

export interface DayInZone {
  year: number;
  month: number;
  day: number;
}

/** The calendar day of `now` in São Paulo. */
export function dayInSaoPaulo(now: Date): DayInZone {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: pick("year"), month: pick("month"), day: pick("day") };
}

const key = (year: number, month: number): ReportMonth => `${year}-${String(month).padStart(2, "0")}`;

/** The month before `{ year, month }`. */
function before(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/** The current month (São Paulo) first, then the 12 complete ones before it: the months a report can be asked for. */
export function reportMonths(now: Date): ReportMonth[] {
  let { year, month } = dayInSaoPaulo(now);
  const months: ReportMonth[] = [];
  for (let i = 0; i <= REPORT_MONTHS_BACK; i++) {
    months.push(key(year, month));
    ({ year, month } = before(year, month));
  }
  return months;
}

/** "novembro de 2026". */
export function monthLabel(month: ReportMonth): string {
  const [year, number] = month.split("-");
  return `${MONTH_NAMES[Number(number) - 1] ?? ""} de ${year}`;
}

export const reportFilename = (month: ReportMonth): string => `relatorio-${month}.pdf`;

/** "2026-11-01": the first day of a report month, as a date for SQL. */
export const monthStart = (month: ReportMonth): string => `${month}-01`;

/**
 * The report the monthly notice announces: the month that just ended. Days 1 to 3, so a missed or failed daily cron
 * run still announces it (the marker table sends once per month); null on any other day.
 */
export function noticeMonth(now: Date): ReportMonth | null {
  const { year, month, day } = dayInSaoPaulo(now);
  if (day > 3) return null;
  const previous = before(year, month);
  return key(previous.year, previous.month);
}

/** Windows-1252 extras beyond Latin-1 that pt-BR text uses: en and em dash, quotes, bullet, ellipsis, euro. */
const EXTRA_CODES = new Set([0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac]);
const drawable = (code: number): boolean => (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || EXTRA_CODES.has(code);

/**
 * Characters the standard Helvetica can draw (WinAnsi): printable ASCII, Latin-1 and the few Windows-1252 extras
 * pt-BR text uses (dashes, quotes, bullet, ellipsis, euro). Everything else is dropped; a line break becomes a space.
 */
export function toWinAnsi(text: string): string {
  return Array.from(text.replace(/\s+/g, " "))
    .filter((c) => drawable(c.codePointAt(0) ?? 0))
    .join("")
    .replace(/ {2,}/g, " ");
}

/** The months of the download select, newest first, with the first letter capitalised ("Novembro de 2026"). */
export function reportMonthOptions(now: Date): { value: ReportMonth; label: string }[] {
  return reportMonths(now).map((value) => {
    const label = monthLabel(value);
    return { value, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}
