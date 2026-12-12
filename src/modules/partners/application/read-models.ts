import type { ClientKind } from "@/shared/domain/client-terms";
import type { OpeningHours } from "../domain/location";
import type { PartnershipStatusName } from "./ports";

export type StoreStatusName = "pending" | "active" | "paused" | "blocked";

export interface PartnerProfileView {
  id: string;
  tradeName: string;
  legalName: string | null;
  cnpj: string | null;
  categoryId: string;
  description: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  website: string | null;
  /** Reais as "45.90", or null. */
  avgTicket: string | null;
  logoUrl: string | null;
  status: StoreStatusName;
}

export interface CategoryOption {
  id: string;
  name: string;
}

export interface LocationView {
  id: string;
  label: string;
  address: string;
  streetNumber: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  postalCode: string | null;
  openingHours: OpeningHours;
  isPrimary: boolean;
}

export interface StaffView {
  id: string;
  displayName: string;
  locationId: string | null;
  locationLabel: string | null;
  status: "active" | "suspended";
  lastUsedAt: string | null;
}

/** D139 — the store's active counter link. The code is not the secret, so the owner reads it any time. */
export interface CounterLinkView {
  id: string;
  code: string;
  createdAt: string;
}

/** D159 — one device released for the store with the store code. */
export interface CounterDeviceView {
  deviceId: string;
  label: string | null;
  enrolledAt: string;
  lastUsedAt: string;
}

/** A parceria seen by the store. */
export interface StorePartnershipView {
  id: string;
  schoolName: string;
  /** Picks the words (escola · empresa) through clientTerms. */
  clientKind: ClientKind;
  status: PartnershipStatusName;
  startedAt: string | null;
  /** D142 — the reason of the last pause or end (null before reasons were asked) and when the status last changed (ISO). */
  statusReason: string | null;
  statusChangedAt: string;
}

/**
 * D142 — a parceria of the store that is paused, or ended in the last days: the Painel shows it as a
 * banner instead of the first steps (the steps stay done; the pause is a separate state).
 */
export interface StorePartnershipNotice {
  id: string;
  schoolName: string;
  /** Picks the words (escola · empresa) through clientTerms. */
  clientKind: ClientKind;
  status: "paused" | "ended";
  /** ISO instant of the change. */
  since: string;
  /** Null on parcerias paused or ended before reasons were asked. */
  reason: string | null;
  /** Who made the change: the store itself, the school, or the platform; null when unknown (older rows). */
  by: "school" | "partner" | "platform" | null;
}

/** A parceria seen by the school. */
export interface SchoolPartnershipView {
  id: string;
  partnerId: string;
  tradeName: string;
  category: string;
  logoUrl: string | null;
  status: PartnershipStatusName;
  storeStatus: StoreStatusName;
  startedAt: string | null;
  activeBenefits: number;
  /** D142 — as on StorePartnershipView. */
  statusReason: string | null;
  statusChangedAt: string;
}
