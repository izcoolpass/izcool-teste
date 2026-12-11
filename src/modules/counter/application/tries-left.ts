import type { RateCheck, RatePeeker } from "@/modules/security";

/** Tries shown as a number only when this few are left; above it the screens just say "incorreto". */
export const TRIES_SHOWN = 5;

/**
 * D159 — how many more tries fit in EVERY budget of `checks`, for a caller that already knows at least one
 * fits. Null when more than `TRIES_SHOWN` are left, or when the limiter cannot answer (fail closed: no number).
 * `peek` with each limit lowered by n - 1 is allowed exactly when n more tries fit.
 * shortcut: the limiter port has no "remaining" read, so this probes `peek` (at most TRIES_SHOWN reads, only
 * after a miss); switch to a `remaining` read if the security module adds one.
 */
export async function triesLeft(limiter: RatePeeker, checks: readonly RateCheck[]): Promise<number | null> {
  const fits = async (n: number): Promise<boolean | null> => {
    if (checks.some((c) => c.rule.limit < n)) return false;
    const verdict = await limiter.peek(checks.map((c) => ({ key: c.key, rule: { ...c.rule, limit: c.rule.limit - n + 1 } })), { failClosed: true });
    return verdict.unavailable ? null : verdict.allowed;
  };
  const many = await fits(TRIES_SHOWN + 1);
  if (many !== false) return null;
  for (let n = 2; n <= TRIES_SHOWN; n += 1) {
    const fit = await fits(n);
    if (fit === null) return null;
    if (!fit) return n - 1;
  }
  return TRIES_SHOWN;
}
