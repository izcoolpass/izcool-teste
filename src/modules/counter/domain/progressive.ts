import { decimalStringToCents, formatBrl } from "@/shared/domain/money";
import type { DiscountKind } from "./savings";
import type { OfferKind } from "./verdict";

/**
 * D149 — the progressive offer: "every N uses, the next one is bigger". The server counts this card's earlier
 * approved uses of THIS offer and decides the value; the browser never sends it.
 */

export interface ProgressiveTerms {
  offerType: OfferKind;
  discountValue: string | null;
  progressiveEvery: number | null;
  progressiveDiscountValue: string | null;
}

export interface AppliedDiscount {
  /** The discount the next use gets, as the database holds it ("20.00"); null for a gift or combo. */
  value: string | null;
  /** The next use is the Nth one of this card on this offer. */
  nth: number;
  /** This use is one of the bigger ones. */
  bigger: boolean;
}

/** `previousUses`: approved uses of this offer by this card (cancelled ones do not count). */
export function appliedDiscount(o: ProgressiveTerms, previousUses: number): AppliedDiscount {
  const nth = previousUses + 1;
  const bigger = o.offerType === "progressiva" && o.progressiveEvery !== null && o.progressiveDiscountValue !== null && nth % o.progressiveEvery === 0;
  return { value: bigger ? o.progressiveDiscountValue : o.discountValue, nth, bigger };
}

/** "5º uso: desconto maior, 30%" or "3º uso: desconto maior, R$ 20,00". */
export function progressiveNote(nth: number, type: DiscountKind, value: string): string {
  const amount = type === "percent" ? `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : formatBrl(decimalStringToCents(value));
  return `${nth}º uso: desconto maior, ${amount}`;
}
