import type { PartnershipState } from "../domain/partnership-state";
import type { SchoolStatus } from "../domain/school";
import type { ClientKind } from "@/shared/domain/client-terms";

export interface PlatformOverview {
  schools: { total: number; active: number; trial: number };
  members: { active: number; activated: number };
  partnersActive: number;
  redemptions30d: number;
  savings30d: string;
  photosPending: number;
  criticalEvents24h: number;
  attention: Array<{ schoolId: string; name: string; stalePhotos: number; members: number; memberLimit: number }>;
}

export interface SchoolRow {
  id: string;
  name: string;
  kind: ClientKind;
  slug: string;
  city: string | null;
  state: string | null;
  prefix: string;
  status: SchoolStatus;
  memberLimit: number;
  members: number;
  networkName: string | null;
}

export interface SchoolPage {
  rows: SchoolRow[];
  total: number;
  counts: { total: number; active: number; trial: number; members: number; capacity: number };
}

export interface SchoolDetail extends SchoolRow {
  planName: string;
  whatsapp: string | null;
  createdAt: string;
  activated: number;
  staff: Array<{ accountId: string; fullName: string; email: string; role: "school_admin" | "school_staff"; accountStatus: "invited" | "active" | "suspended" }>;
}

export interface InviteStatus {
  accountId: string;
  status: "pending" | "sent" | "failed" | "dead";
  lastError: string | null;
  createdAt: string;
}

export interface NetworkSchool {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  status: SchoolStatus;
  memberLimit: number;
  members: number;
  activated: number;
  /** Approved validations in the selected period (NETWORK_PERIODS). */
  redemptions: number;
  /** Savings in the selected period, decimal string in reais. */
  savings: string;
  photosPending: number;
  /** Current pending photos waiting longer than ATTENTION.stalePhotoHours. */
  stalePhotos: number;
  /** Whole days since the school was registered (for the activation grace period). */
  ageDays: number;
  /** Lojas parceiras whose parceria and store are both active. */
  activePartners: number;
}

export interface NetworkStaffContact {
  accountId: string;
  fullName: string;
  email: string;
  role: "school_admin" | "school_staff";
  accountStatus: "invited" | "active" | "suspended";
}

/** A loja parceira of one unit (D96), with its use in the selected period. */
export interface UnitPartner {
  partnerId: string;
  tradeName: string;
  category: string;
  state: PartnershipState;
  /** Benefícios the members can use today (active, approved, not expired). */
  activeBenefits: number;
  redemptions: number;
  savings: string;
}

/** A benefício ranked by validations in the selected period. */
export interface TopBenefit {
  benefitId: string;
  title: string;
  tradeName: string;
  redemptions: number;
  savings: string;
}

/** A loja parceira across the network: how many units it serves and its use in the period. */
export interface NetworkPartner {
  partnerId: string;
  tradeName: string;
  category: string;
  units: number;
  redemptions: number;
  savings: string;
}

/** One unit as its network sees it (D94): counts, plan and contacts — never a member's data. */
export interface NetworkSchoolDetail extends NetworkSchool {
  networkName: string;
  planName: string;
  createdAt: string;
  whatsapp: string | null;
  students: number;
  employees: number;
  staff: NetworkStaffContact[];
  partners: UnitPartner[];
  topBenefits: TopBenefit[];
}

export interface FormOptions {
  plans: Array<{ id: string; name: string; maxMembers: number }>;
  networks: Array<{ id: string; name: string }>;
}

/** D146 - one network in the super admin's list. */
export interface NetworkRow {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended" | "cancelled";
  units: number;
  admins: number;
}

export interface NetworkAdminRow {
  accountId: string;
  fullName: string;
  email: string;
  accountStatus: "invited" | "active" | "suspended";
  /** Other active roles or cards on the account: its e-mail is then not this network's to change (D113). */
  otherRoles: number;
}

export interface NetworkAdminDetail extends NetworkRow {
  createdAt: string;
  schools: Array<{ id: string; name: string; status: "trial" | "active" | "suspended" | "cancelled" }>;
  adminRows: NetworkAdminRow[];
}

/** D181 - one unit of a network as the super admin sees it: active cards against the limit, and what needs attention. */
export interface NetworkUnitHealth {
  id: string;
  networkId: string;
  name: string;
  status: SchoolStatus;
  members: number;
  memberLimit: number;
  activated: number;
  stalePhotos: number;
  ageDays: number;
}

/** D181 - a row of the super admin's list of networks. */
export interface NetworkOverviewRow extends NetworkRow {
  /** E-mails of the administrators whose account is active. */
  adminEmails: string[];
  /** Accounts still `invited` plus role invitations waiting for an answer. */
  pendingInvites: number;
  members: number;
  memberLimit: number;
  /** Units suspended or with at least one alert. */
  problemUnits: number;
}

/** D181 - the head of a network's page: its units' numbers. */
export interface NetworkHealth {
  units: NetworkUnitHealth[];
  members: number;
  memberLimit: number;
  problemUnits: number;
}
