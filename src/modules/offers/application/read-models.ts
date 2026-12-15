import type { AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { BenefitStatus, DiscountType, LimitRule, LimitScope, OfferType, ReviewStatus } from "../domain/types";

/** The terms of an offer, as the screens read them. */
export interface OfferTerms {
  offerType: OfferType;
  discountType: DiscountType;
  /** Numeric text ("20.00"), null for a gift or combo. */
  discountValue: string | null;
  /** D167 — the groups it is for. */
  audience: AudienceGroup[];
  /** The institution's kind, for the words ("colaboradores"). */
  clientKind: ClientKind;
  limitRule: LimitRule;
  limitQty: number;
  limitScope: LimitScope;
  cooldownHours: number | null;
  maxRedemptions: number | null;
  /** reconquista: days away before the offer fits a card. */
  winbackDays: number | null;
  /** progressiva: every Nth use gets `progressiveDiscountValue` (numeric text, same discount type as the base). */
  progressiveEvery: number | null;
  progressiveDiscountValue: string | null;
  validWeekdays: number[];
  validFromTime: string | null;
  validToTime: string | null;
  /** ISO instants; shown in the school's time zone. */
  startsAt: string | null;
  endsAt: string | null;
}

/** One offer in the store's own list and edit form. */
export interface StoreBenefit extends OfferTerms {
  id: string;
  partnershipId: string;
  schoolName: string;
  timeZone: string;
  title: string;
  description: string | null;
  terms: string | null;
  status: BenefitStatus;
  approval: ReviewStatus;
  reviewNote: string | null;
  redemptionsCount: number;
  /** horario_morto: the store asked to warn the members when the offer is published. */
  notifyMembers: boolean;
  /** "YYYY-MM-DDTHH:mm" in the school's zone, for the date fields. */
  startsAtLocal: string | null;
  endsAtLocal: string | null;
  /** The institution has dependents on: the form offers their boxes (D167). */
  dependents: boolean;
}

/** A parceria the store can create offers for. */
export interface OfferPartnership {
  id: string;
  schoolName: string;
  clientKind: ClientKind;
  dependents: boolean;
}

/** One offer in the school's moderation list. */
export interface SchoolBenefit extends OfferTerms {
  id: string;
  partnerId: string;
  tradeName: string;
  logoUrl: string | null;
  timeZone: string;
  title: string;
  description: string | null;
  terms: string | null;
  status: BenefitStatus;
  approval: ReviewStatus;
  reviewNote: string | null;
  createdAt: string;
}

export interface CatalogPartner {
  id: string;
  tradeName: string;
  categoryId: string;
  category: string;
  logoUrl: string | null;
}

/** One offer in the member's catalog. */
export interface CatalogBenefit extends OfferTerms {
  id: string;
  title: string;
  timeZone: string;
  schoolName: string;
  partner: CatalogPartner;
}

export interface CatalogLocation {
  id: string;
  label: string;
  address: string;
  streetNumber: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  isPrimary: boolean;
  openingHours: Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", [string, string][]>>;
}

/** The detail page: the offer, its rules in words, and where and how to reach the store. */
export interface CatalogDetail extends CatalogBenefit {
  description: string | null;
  terms: string | null;
  partnerDescription: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  website: string | null;
  locations: CatalogLocation[];
}

export interface CatalogFilters {
  q: string;
  category: string;
}
