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
  /** D139 — when the personal code was last generated; null = no code yet. The code itself is never readable. */
  accessCodeSetAt: string | null;
}

/** D139 — the store's active counter link. The code is not the secret, so the owner reads it any time. */
export interface CounterLinkView {
  id: string;
  code: string;
  createdAt: string;
}

/** D139 — one device released for one attendant. */
export interface StaffDeviceView {
  staffId: string;
  deviceId: string;
  label: string | null;
  enrolledAt: string;
  lastUsedAt: string;
}

/** A parceria seen by the store. */
export interface StorePartnershipView {
  id: string;
  schoolName: string;
  status: PartnershipStatusName;
  startedAt: string | null;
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
}
