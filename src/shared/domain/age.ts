const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The first day a person is 18: birth date + 18 years, `YYYY-MM-DD`. A 29 February birth date falls
 * on 28 February in a common year (same as PostgreSQL `date + interval '18 years'`).
 */
export function eighteenthBirthday(birthDate: string): string {
  const [y, m, d] = birthDate.split("-").map(Number) as [number, number, number];
  const year = y + 18;
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${year}-${pad(m)}-${pad(Math.min(d, lastDay))}`;
}

/** Still under 18 on `today` (`YYYY-MM-DD`, the school calendar day): the birthday itself already makes an adult. */
export function isUnder18(birthDate: string, today: string): boolean {
  return today < eighteenthBirthday(birthDate);
}
