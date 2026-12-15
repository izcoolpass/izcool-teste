import { isLiveOffer, offerChange, type OfferChange } from "../domain/offer-change";
import type { BoardOffer, OfferBoardData } from "./ports";

export interface BoardEntry {
  offer: BoardOffer;
  change: OfferChange | null;
}

export interface OfferBoard {
  /** Institutions with a live parceria, each with the offers the counter accepts today (a paused one accepts none). */
  schools: { id: string; name: string; paused: boolean; offers: BoardEntry[] }[];
  /** Everything that changed in the last 14 days, newest first, what left included. */
  changes: { offer: BoardOffer; change: OfferChange }[];
  /** How many of them this attendant has not seen. */
  unseen: number;
}

/** D166 — the page the attendant reads, from one read of the store. Pure. */
export function buildOfferBoard(data: OfferBoardData, now: Date): OfferBoard {
  const entries = data.offers.map((offer) => ({ offer, change: offerChange(offer.facts, now) }));
  const changes = entries.flatMap((e) => (e.change ? [{ offer: e.offer, change: e.change }] : [])).sort((a, b) => b.change.at.localeCompare(a.change.at));
  const seen = data.seenAt === null ? 0 : new Date(data.seenAt).getTime();
  return {
    schools: data.schools.map((s) => ({ id: s.id, name: s.name, paused: s.status === "paused", offers: entries.filter((e) => e.offer.schoolId === s.id && isLiveOffer(e.offer.facts, now)) })),
    changes,
    unseen: changes.filter((c) => new Date(c.change.at).getTime() > seen).length,
  };
}
