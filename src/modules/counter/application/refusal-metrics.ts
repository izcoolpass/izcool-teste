import type { MetricHit } from "@/shared/domain/metrics";
import type { DenyReason } from "../domain/verdict";
import type { LookupCard } from "./ports";

/** Reasons of the offer, not of the card: the same card may be refused on two offers for the same reason. */
const OFFER_REASONS: readonly DenyReason[] = ["promocao_encerrada", "fora_do_horario", "esgotado", "limite_atingido"];

/** Looking the same card up three times is one refusal a day, not three. */
const onceOf = (memberId: string, partnerId: string, reason: DenyReason) => `${memberId}|${partnerId}|${reason}`;

/** D174 — what a lookup showed in red: the card itself, or (when the card is fine) each offer that does not fit right now. */
export function lookupHits(cards: readonly LookupCard[], partnerId: string): MetricHit[] {
  return cards.flatMap((card): MetricHit[] => {
    const [problem] = card.problems;
    // The attendant may still waive this one; if not, the second step counts the refusal. A missing photo counts here
    // even so (D183): the number says how many people reach the counter without one, whether or not the courtesy follows.
    if (card.courtesy && problem !== "foto_pendente") return [];
    // D178: a refusal for the photo also says which case it was (never sent, waiting, refused), never why the school refused it.
    const photo: Record<string, string> = problem === "foto_pendente" && card.missingPhoto ? { foto: card.missingPhoto } : {};
    if (problem) return [{ metric: "balcao.recusas", schoolId: card.schoolId, partnerId, details: { motivo: problem, ...photo }, once: onceOf(card.memberId, partnerId, problem) }];
    return card.offers.flatMap((o): MetricHit[] =>
      o.verdict.ok ? [] : [{ metric: "balcao.ofertas_fora", benefitId: o.benefitId, details: { motivo: o.verdict.reason }, once: `${card.memberId}|${o.benefitId}|${o.verdict.reason}` }]);
  });
}

/** D174 — the second step answered no. A card problem already counted at the lookup is not counted again. */
export function confirmHit(memberId: string, benefitId: string, partnerId: string, reason: DenyReason): MetricHit {
  return { metric: "balcao.recusas", benefitId, details: { motivo: reason }, once: OFFER_REASONS.includes(reason) ? `${memberId}|${benefitId}|${reason}` : onceOf(memberId, partnerId, reason) };
}
