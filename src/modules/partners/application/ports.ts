import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { InviteStoreInput } from "../domain/invite";
import type { LocationInput } from "../domain/location";
import type { PartnerProfileInput } from "../domain/profile";
import type { CreateStaffInput } from "../domain/staff";

/** The store owner behind the active profile. `partnerId` comes from the profile, never from input. */
export interface PartnerActor {
  accountId: string;
  requestIp: string | null;
  partnerId: string | null;
}
export type PartnerOwner = PartnerActor & { partnerId: string };

/** The school coordination behind the active profile (only it invites and manages parcerias). */
export interface SchoolPartnersActor {
  accountId: string;
  requestIp: string | null;
  schoolId: string | null;
  isCoordinator: boolean;
}
export type SchoolCoordinator = SchoolPartnersActor & { schoolId: string };

export type WriteOutcome = "ok" | "not_found";
/** A unique violation mapped to the form field it belongs to. */
export type Conflict = { conflict: Record<string, string[]> };

export interface PartnerProfileStore {
  /** ONE transaction as the owner's session (RLS + guard triggers): update, then audit. */
  update(actor: PartnerOwner, input: PartnerProfileInput): Promise<WriteOutcome | Conflict>;
  /** ONE transaction: point the store at `path` (null removes it), audit, then run `upload`. Returns the previous file. */
  setLogo(actor: PartnerOwner, path: string | null, upload: () => Promise<void>): Promise<{ previous: string | null } | "not_found">;
  /** As the viewer's session: is this the current logo of a store the viewer may read? */
  isCurrentLogo(viewer: { accountId: string; requestIp: string | null }, partnerId: string, path: string): Promise<boolean>;
}

export interface LocationStore {
  create(actor: PartnerOwner, input: LocationInput): Promise<{ id: string }>;
  update(actor: PartnerOwner, locationId: string, input: LocationInput): Promise<WriteOutcome>;
  /** Refused with "primary" while it is the primary and other addresses exist. */
  remove(actor: PartnerOwner, locationId: string): Promise<WriteOutcome | "primary">;
}

/** What the database keeps of a PIN: the digest the counter compares and a sealed copy for the owner (D169). */
export interface StoredPin {
  pinDigest: string;
  pinSealed: string;
}

export interface StaffStore {
  create(actor: PartnerOwner, input: CreateStaffInput & StoredPin): Promise<{ id: string } | Conflict | "location_not_found">;
  update(actor: PartnerOwner, staffId: string, input: { displayName: string; locationId: string | null }): Promise<WriteOutcome | Conflict | "location_not_found">;
  setPin(actor: PartnerOwner, staffId: string, pin: StoredPin): Promise<WriteOutcome | Conflict>;
  /** D169 — the sealed PIN, recorded in the audit as seen; null when it was set before PINs were kept sealed. */
  revealPin(actor: PartnerOwner, staffId: string): Promise<{ sealed: string | null } | "not_found">;
  /** Suspending never deletes: the history keeps the name (US6.5). Reactivating can collide with another active PIN. */
  setStatus(actor: PartnerOwner, staffId: string, status: "active" | "suspended"): Promise<WriteOutcome | Conflict>;
}

/** D139/D159 - the counter link and the store's devices. Every call is ONE transaction as the owner session (RLS), with its audit row. */
export interface CounterLinkStore {
  create(actor: PartnerOwner, code: string): Promise<{ id: string } | "exists" | "code_taken">;
  /** Revokes the active link and its devices and opens the new one. */
  rotate(actor: PartnerOwner, code: string): Promise<{ id: string } | "no_link" | "code_taken">;
  /** D159 - switches one device of the store off. */
  revokeDevice(actor: PartnerOwner, deviceId: string): Promise<WriteOutcome>;
}

export type PartnershipStatusName = "pending" | "active" | "paused" | "ended";
export type PartnershipChange = { from: PartnershipStatusName; to: PartnershipStatusName };

export interface PartnershipStore {
  /**
   * ONE transaction as the actor's session: read the current status under lock, let the caller
   * decide the target, update with the reason (the DB guard re-checks the transition for this actor),
   * audit, and the DB trigger notifies the other side.
   */
  change(
    actor: { accountId: string; requestIp: string | null },
    partnershipId: string,
    side: "school" | "partner",
    decide: (current: PartnershipStatusName) => PartnershipStatusName | null,
    reason: string | null,
  ): Promise<PartnershipChange | "not_found" | "refused">;
}

/** Privileged: creating the store's account, partner row, owner role and parceria. Authorization happened in the use case. */
export interface InviteStore {
  /** The account behind this e-mail and what it can be linked to; null when none. */
  ownerLookup(email: string): Promise<{ accountId: string; status: "invited" | "active" | "suspended"; partnerIds: string[]; otherRoles: boolean } | null>;
  /** One transaction: partner + account + role + parceria + invite in the outbox + audit. */
  inviteNew(input: InviteStoreInput, owner: { accountId: string; isNew: boolean; needsInvite: boolean }, school: SchoolCoordinator): Promise<"ok" | "category_not_found">;
  /** An existing store: a PENDING parceria the store must accept (V04); an ended one is reopened. */
  inviteExisting(partnerId: string, school: SchoolCoordinator): Promise<"ok" | "unchanged" | "partner_unavailable">;
}

export interface AuthUsers {
  ensureUser(email: string, fullName: string): Promise<string | null>;
}

export interface LogoFiles {
  put(path: string, webp: Uint8Array): Promise<void>;
  remove(paths: readonly string[]): Promise<void>;
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

export interface PartnersDeps {
  profile: PartnerProfileStore;
  locations: LocationStore;
  staff: StaffStore;
  counterLinks: CounterLinkStore;
  partnerships: PartnershipStore;
  invites: InviteStore;
  authUsers: AuthUsers;
  logoFiles: LogoFiles;
  images: { logo(bytes: Uint8Array): Promise<{ webp: Uint8Array } | "unreadable" | "too_small"> };
  outbox: { deliverSoon(): void };
  pinDigest(partnerId: string, pin: string): string;
  sealPin(partnerId: string, pin: string): string;
  /** null when the value does not open (unknown key, tampered, another store's). */
  openPin(partnerId: string, sealed: string): string | null;
  /** D139 - a random link code. */
  newLinkCode(): string;
  newId(): string;
  limiter: RateLimiter;
  events: SecurityEventSink;
  /** D121: demo mode refuses logo uploads. */
  demo?: boolean;
}
