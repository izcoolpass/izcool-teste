/** How much one person used the card in the school: approved uses only, cancelled ones never count (D105). */
export interface MemberUsage {
  uses: number;
  savedCents: number;
  /** ISO instant of the latest approved use, or null when there is none. */
  lastUseAt: string | null;
}

/** "Nenhum uso", "1 uso", "12 usos". */
export function usesLabel(uses: number): string {
  if (uses === 0) return "Nenhum uso";
  return uses === 1 ? "1 uso" : `${uses} usos`;
}
