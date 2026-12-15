/** D166 — what changed in the store's offers, for the attendant. Pure: facts in, one change (or none) out. */

export const CHANGE_WINDOW_DAYS = 14;
const WINDOW_MS = CHANGE_WINDOW_DAYS * 86_400_000;

export type OfferChangeKind = "new" | "changed" | "back" | "removed";
export interface OfferChange {
  kind: OfferChangeKind;
  /** ISO instant. */
  at: string;
  /** Why it left the counter; null for the other kinds. */
  reason: string | null;
}

/** Instants are ISO text. `firstLiveAt`: the first time the institution's approval let it be used; null = never valid yet. */
export interface OfferChangeFacts {
  status: string;
  approval: string;
  partnership: string;
  endsAt: string | null;
  firstLiveAt: string | null;
  updatedAt: string | null;
  statusAt: string | null;
  reviewedAt: string | null;
  partnershipAt: string | null;
}

const ms = (iso: string | null) => (iso === null ? null : new Date(iso).getTime());

/** Everything that stops the offer now, with when it started. Empty = the counter accepts it. */
function stops(f: OfferChangeFacts, now: number): { at: number; reason: string }[] {
  const out: { at: number | null; reason: string }[] = [];
  if (f.partnership !== "active") out.push({ at: ms(f.partnershipAt), reason: f.partnership === "paused" ? "Parceria pausada" : "Parceria encerrada" });
  if (f.status !== "active") out.push({ at: ms(f.statusAt), reason: f.status === "paused" ? "Pausada pela loja" : "Retirada pela loja" });
  if (f.approval === "pending") out.push({ at: ms(f.updatedAt), reason: "Mudou e espera a aprovação da instituição" });
  if (f.approval === "rejected") out.push({ at: ms(f.reviewedAt), reason: "Recusada pela instituição" });
  const ends = ms(f.endsAt);
  if (ends !== null && ends <= now) out.push({ at: ends, reason: "O prazo terminou" });
  return out.map((s) => ({ ...s, at: s.at ?? 0 }));
}

export const isLiveOffer = (f: OfferChangeFacts, now: Date): boolean => stops(f, now.getTime()).length === 0;

/** The change to highlight, or null when nothing happened in the last 14 days. An offer that never was valid is not news. */
export function offerChange(f: OfferChangeFacts, now: Date): OfferChange | null {
  const first = ms(f.firstLiveAt);
  if (first === null) return null;
  const t = now.getTime();
  const recent = (at: number) => at > t - WINDOW_MS;
  const change = (kind: OfferChangeKind, at: number, reason: string | null = null): OfferChange => ({ kind, at: new Date(at).toISOString(), reason });

  const blocked = stops(f, t);
  if (blocked.length > 0) {
    // The first stop is when it left the counter: a later one (the parceria pausing too) is not news.
    const left = blocked.reduce((a, b) => (b.at < a.at ? b : a));
    return recent(left.at) ? change("removed", left.at, left.reason) : null;
  }
  // An edit that went through review is valid again only from the approval on.
  const updated = ms(f.updatedAt);
  const changedAt = updated !== null && updated > first ? Math.max(updated, ms(f.reviewedAt) ?? 0) : 0;
  const backAt = Math.max(ms(f.statusAt) ?? 0, ms(f.partnershipAt) ?? 0);
  if (recent(first)) return change("new", Math.max(first, changedAt, backAt));
  if (recent(changedAt) && changedAt >= backAt) return change("changed", changedAt);
  return backAt > first && recent(backAt) ? change("back", backAt) : null;
}
