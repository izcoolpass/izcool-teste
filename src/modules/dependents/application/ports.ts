import type { AcceptedPlan, KnownAccount } from "@/modules/guardianship";
import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { SlotRequestEligibility, SlotRules } from "../domain/slot-request";
import type { DependentDraft, DependentRelationship, DependentStatus, SlotView } from "../domain/dependent";

/** The holder (student or employee card) acting for their own dependents. Ids come from the session, never from input. */
export interface HolderActor {
  accountId: string;
  requestIp: string | null;
  /** Null unless the active profile is the holder's own student or employee card (never a guardian, never a dependent). */
  memberId: string | null;
  schoolId: string | null;
  /** D143: the words of the messages. */
  clientKind?: ClientKind | null;
}
export type ScopedHolder = HolderActor & { memberId: string; schoolId: string };

/** Coordination or secretaria (RH) of the active school; `schoolId` comes from the profile. */
export interface StaffActor {
  accountId: string;
  requestIp: string | null;
  schoolId: string | null;
  clientKind?: ClientKind | null;
}
export type ScopedStaff = StaffActor & { schoolId: string };

export interface PlatformActor {
  accountId: string;
  requestIp: string | null;
  isSuperAdmin: boolean;
}

export type RequestOutcome =
  | { kind: "created"; memberId: string; adult: boolean }
  | { kind: "not_enabled" | "holder_inactive" | "email_required" | "email_taken" | "cpf_holder" | "cpf_dependent" | "paid_only" | "full" }
  /** Every free slot is taken or still locked (D10); `until` = the earliest end of a lock. */
  | { kind: "slot_locked"; until: string | null };

export type ApproveOutcome =
  | "ok" | "not_found" | "already_decided" | "own_household" | "holder_inactive" | "not_enabled" | "account_has_card"
  /** The dependent card is not active (suspended or cancelled): reactivate it first. */
  | "card_inactive"
  /** The dependent turned 18 after the use case read the request: no login was prepared, try again. */
  | "login_required"
  /** The adult's e-mail is on another card of the school now. */
  | "email_taken";
export type RejectOutcome = "ok" | "not_found" | "already_decided" | "own_household";
export type RemoveOutcome = "ok" | "not_found" | "own_household";
export type ReactivateOutcome = "ok" | "not_found" | "own_household" | "not_suspended" | "holder_inactive";
export type InviteOutcome = "ok" | "not_found" | "own_household" | "holder_inactive" | "not_adult" | "has_login" | "account_has_card" | "email_taken";

/** Who removes: the holder (own dependents only), the staff of the school or the super admin as support (`staff.schoolId` from the form). D99 applies to both. */
export type RemoveBy = { by: "holder"; holder: ScopedHolder } | { by: "staff" | "platform"; staff: ScopedStaff };

/** The account an adult dependent logs in with: `plan` says how it was found or made (D134). */
export interface DependentLogin {
  plan: AcceptedPlan;
  accountId: string;
}

/** What the use case needs to decide an approval, read before the transaction (a pending request of THIS school). */
export interface PendingContact {
  fullName: string;
  email: string | null;
  adult: boolean;
  /** A refusal that needs no login (own family, holder, switch, card status): checked before any account is created. */
  refusal: Exclude<ApproveOutcome, "ok"> | null;
}

/** An approved dependent as the staff's access invite sees them. */
export interface InviteContact {
  fullName: string;
  refusal: Exclude<InviteOutcome, "ok"> | null;
}

export interface DependentStore {
  /** The holder's school calendar day and whether dependents are on; null when the holder card is not the actor's or not active. */
  schoolContext(holder: ScopedHolder): Promise<{ today: string; enabled: boolean } | null>;
  /**
   * ONE transaction: lock the holder card, create the missing slots, choose the first free one, check
   * the CPF (titular, live dependent), create or reopen the dependent member and the
   * pending link, audit `dependent.requested` and queue the notice to the school staff.
   */
  request(holder: ScopedHolder, draft: DependentDraft, cpf: { digest: string; sealed: string }): Promise<RequestOutcome>;
  /** The pending request of this school behind `memberId`, or null. */
  contact(staff: ScopedStaff, memberId: string): Promise<PendingContact | null>;
  /**
   * ONE transaction: lock the request (of THIS school), re-check the holder, D99 and the login account of an adult,
   * approve (the trigger locks the slot for 6 months), audit, notify the holder, and queue the invite or notice of an adult.
   */
  approve(staff: ScopedStaff, memberId: string, login: DependentLogin | null): Promise<ApproveOutcome>;
  /** ONE transaction: bring back an approved dependent suspended with the holder (holder active, D99) + audit `dependent.reactivated`. */
  reactivate(staff: ScopedStaff, memberId: string): Promise<ReactivateOutcome>;
  /** The approved dependent of this school behind `memberId`, or null. */
  inviteContact(staff: ScopedStaff, memberId: string): Promise<InviteContact | null>;
  /** ONE transaction: link the login of an approved adult dependent that has none, audit `dependent.invited`, queue the invite or notice. */
  invite(staff: ScopedStaff, memberId: string, email: string, login: DependentLogin): Promise<InviteOutcome>;
  /** ONE transaction: reject (reason required) + audit + notice to the holder. */
  reject(staff: ScopedStaff, memberId: string, reason: string): Promise<RejectOutcome>;
  /** ONE transaction: remove a pending or approved dependent (reason required) + audit; the slot stays locked. */
  remove(by: RemoveBy, memberId: string, reason: string): Promise<RemoveOutcome>;
}

/** What the platform admin switch needs: one locked update of the settings row as the admin's own session, plus its audit. */
export interface EnableStore {
  set(schoolId: string, enabled: boolean, reason: string, actor: PlatformActor): Promise<"ok" | "unchanged" | "not_found">;
}

export interface DependentAccounts {
  byEmail(email: string): Promise<KnownAccount>;
  /** Creates the Auth user (unconfirmed, no e-mail: the invite goes out from the outbox after commit). */
  ensureUser(email: string, fullName: string): Promise<string | null>;
}

export interface DependentDeps {
  store: DependentStore;
  accounts: DependentAccounts;
  cpf: { digest(cpf: string): string; seal(cpf: string): string };
  limiter: RateLimiter;
  events: SecurityEventSink;
  outbox: { deliverSoon(): void };
  /** D121: the demo only holds fictitious e-mails. */
  demo: boolean;
}

/**
 * D160 — who decides a slot release request and switches the request form: the institution's admin
 * (`school_admin` of the active profile, `schoolId` from it) or the super admin (`schoolId` from the form).
 * `by` is null for every other profile.
 */
export interface SlotDecider {
  accountId: string;
  requestIp: string | null;
  by: "institution" | "platform" | null;
  schoolId: string | null;
  clientKind?: ClientKind | null;
}
export type ScopedDecider = SlotDecider & { by: "institution" | "platform"; schoolId: string };

export type SlotRequestOutcome =
  | { kind: "created"; requestId: string }
  | { kind: "not_found" | "holder_inactive" }
  | Exclude<SlotRequestEligibility, { kind: "eligible" }>;
export type SlotDecisionOutcome = "ok" | "not_found" | "already_decided" | "own_household" | "limit_reached";
export type SlotSwitchOutcome = "ok" | "unchanged" | "not_found";

export interface SlotRequestStore {
  /** ONE transaction: lock the holder's slot, check the D180 rules (holder row locked first), insert the request (the lock's end read in SQL), audit `dependent_slot.requested`. */
  request(holder: ScopedHolder, slotIndex: number, reason: string): Promise<SlotRequestOutcome>;
  /** ONE transaction: lock the pending request of THIS school, D99, decide, free the slot on approval, audit `dependent_slot.decided`, notify the holder. */
  decide(decider: ScopedDecider, requestId: string, decision: "approve" | "reject", reason: string | null): Promise<SlotDecisionOutcome>;
  /** ONE transaction as the decider's own session (RLS, column grant): the three rules and their audit row. */
  setRules(decider: ScopedDecider, rules: SlotRules, reason: string | null): Promise<SlotSwitchOutcome>;
}

export interface SlotRequestDeps {
  store: SlotRequestStore;
  limiter: RateLimiter;
  events: SecurityEventSink;
}

export interface EnableDeps {
  store: EnableStore;
  limiter: RateLimiter;
}

/** One dependent as the holder sees them. No CPF: the holder typed it. */
export interface OwnDependent {
  memberId: string;
  fullName: string;
  birthDate: string;
  relationship: DependentRelationship;
  relationshipNote: string | null;
  status: Extract<DependentStatus, "pending" | "approved" | "rejected">;
  rejectionReason: string | null;
  requestedAt: string;
  /** An adult with a login of their own (invited or active). */
  hasLogin: boolean;
}

export interface OwnDependentsView {
  enabled: boolean;
  clientKind: ClientKind;
  /** wa.me to the school secretaria (D38): the holder sends the warning. Null when the school has no number. */
  schoolWhatsapp: string | null;
  slots: SlotView[];
  dependents: OwnDependent[];
}

/** One request in the school queue. The CPF is already masked, the e-mail too. */
export interface PendingDependent {
  memberId: string;
  fullName: string;
  maskedCpf: string;
  birthDate: string;
  adult: boolean;
  maskedEmail: string | null;
  relationship: DependentRelationship;
  relationshipNote: string | null;
  holderName: string;
  holderKind: "student" | "employee";
  slotIndex: number;
  requestedAt: string;
  /** D99: the deciding person is the holder or the dependent, or the holder is in their own household. */
  ownHousehold: boolean;
}
