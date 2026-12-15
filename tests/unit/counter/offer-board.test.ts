import { describe, expect, it } from "vitest";
import { buildOfferBoard } from "@/modules/counter/application/offer-board";
import type { BoardOffer } from "@/modules/counter/application/ports";
import { isLiveOffer, offerChange, type OfferChangeFacts } from "@/modules/counter/domain/offer-change";

const NOW = new Date("2026-12-15T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const facts = (over: Partial<OfferChangeFacts> = {}): OfferChangeFacts => ({
  status: "active", approval: "approved", partnership: "active", endsAt: null, firstLiveAt: ago(60), updatedAt: null, statusAt: null, reviewedAt: null, partnershipAt: ago(90), ...over,
});

describe("offerChange (D166)", () => {
  it("an old offer with nothing recent is not news; one first valid in the last 14 days is new", () => {
    expect(offerChange(facts(), NOW)).toBeNull();
    expect(offerChange(facts({ firstLiveAt: ago(13) }), NOW)).toMatchObject({ kind: "new", at: ago(13) });
    expect(offerChange(facts({ firstLiveAt: ago(15) }), NOW)).toBeNull();
  });

  it("an edit counts from its approval; a pause that ended counts as back", () => {
    expect(offerChange(facts({ updatedAt: ago(5), reviewedAt: ago(3) }), NOW)).toMatchObject({ kind: "changed", at: ago(3) });
    expect(offerChange(facts({ statusAt: ago(2) }), NOW)).toMatchObject({ kind: "back", at: ago(2) });
    expect(offerChange(facts({ partnershipAt: ago(1) }), NOW)).toMatchObject({ kind: "back" });
  });

  it.each([
    [{ status: "paused", statusAt: ago(2) }, "Pausada pela loja"],
    [{ status: "archived", statusAt: ago(2) }, "Retirada pela loja"],
    [{ partnership: "paused", partnershipAt: ago(2) }, "Parceria pausada"],
    [{ partnership: "ended", partnershipAt: ago(2) }, "Parceria encerrada"],
    [{ approval: "pending", updatedAt: ago(2) }, "Mudou e espera a aprovação da instituição"],
    [{ approval: "rejected", reviewedAt: ago(2) }, "Recusada pela instituição"],
    [{ endsAt: ago(2) }, "O prazo terminou"],
  ])("what left the counter says why: %o", (over, reason) => {
    const f = facts(over);
    expect(isLiveOffer(f, NOW)).toBe(false);
    expect(offerChange(f, NOW)).toEqual({ kind: "removed", at: ago(2), reason });
  });

  it("an offer gone long ago is not news again when the parceria pauses, nor is one that never was valid", () => {
    expect(offerChange(facts({ status: "archived", statusAt: ago(40), partnership: "paused", partnershipAt: ago(1) }), NOW)).toBeNull();
    expect(offerChange(facts({ firstLiveAt: null, approval: "pending", updatedAt: ago(1) }), NOW)).toBeNull();
  });
});

describe("buildOfferBoard (D166)", () => {
  const offer = (id: string, schoolId: string, f: OfferChangeFacts) => ({ id, schoolId, schoolName: schoolId, facts: f }) as BoardOffer;
  const offers = [offer("old", "A", facts()), offer("new", "A", facts({ firstLiveAt: ago(1) })), offer("gone", "A", facts({ status: "archived", statusAt: ago(4) })), offer("b", "B", facts({ partnership: "paused", partnershipAt: ago(30) }))];
  const schools = [{ id: "A", name: "A", status: "active" as const }, { id: "B", name: "B", status: "paused" as const }];

  it("lists only what the counter accepts per institution, and the changes newest first", () => {
    const board = buildOfferBoard({ schools, offers, seenAt: null }, NOW);
    expect(board.schools.map((s) => [s.id, s.paused, s.offers.map((e) => e.offer.id)])).toEqual([["A", false, ["old", "new"]], ["B", true, []]]);
    expect(board.changes.map((c) => c.offer.id)).toEqual(["new", "gone"]);
  });

  it("counts only what this attendant has not seen", () => {
    expect(buildOfferBoard({ schools, offers, seenAt: null }, NOW).unseen).toBe(2);
    expect(buildOfferBoard({ schools, offers, seenAt: ago(2) }, NOW).unseen).toBe(1);
    expect(buildOfferBoard({ schools, offers, seenAt: ago(0) }, NOW).unseen).toBe(0);
  });
});
