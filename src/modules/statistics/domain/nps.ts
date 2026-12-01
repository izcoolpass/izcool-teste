/** A store or school is shown an NPS only from this many answers on: below it one person could be identified (D152). */
export const MIN_NPS_ANSWERS = 5;

export interface NpsCounts {
  answers: number;
  /** Scores 9 and 10. */
  promoters: number;
  /** Scores 0 to 6. */
  detractors: number;
}

/** %promoters minus %detractors, from -100 to 100, rounded; null while there are too few answers. */
export function npsScore({ answers, promoters, detractors }: NpsCounts): number | null {
  if (answers < MIN_NPS_ANSWERS) return null;
  return Math.round(((promoters - detractors) / answers) * 100);
}
