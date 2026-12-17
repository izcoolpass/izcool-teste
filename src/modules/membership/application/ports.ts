import type { GuardianImportPort, GuardianPlan } from "@/modules/guardianship";
import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { Analytics } from "@/shared/domain/analytics";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { IssueCodesInput } from "../domain/activation-codes";
import type { ChangeField } from "../domain/change-request";
import type { ErasureReason } from "../domain/erasure";
import type { ImportMode, ImportPlan, LineError, Snapshot, ValidRow } from "../domain/import-plan";
import type { MemberInput, MemberStatus, RegistrableKind } from "../domain/member";
import type { PhotoReviewInput, ViewablePhotoStatus } from "../domain/photo";

/** School staff acting on their own school. `schoolId` comes from the active profile, never from input. */
export interface MembershipActor {
  accountId: string;
  requestIp: string | null;
  schoolId: string | null;
  /** D143: the words of the messages (escola or empresa). Missing reads as a school. */
  clientKind?: ClientKind | null;
}

/** What a registration needs from the PII layer (D72): the lookup digest and the sealed value. */
export interface CpfProtector {
  digest(cpf: string): string;
  seal(cpf: string): string;
  /** Opens a sealed member CPF (11 digits). Only the audited reveal use case calls it. */
  open(sealed: string): string;
}

export type ExistingHolder = { kind: RegistrableKind | "dependent" } | null;

export type InsertOutcome = { memberId: string } | { conflicts: Record<string, string[]> } | "member_limit";

/** `own_card`: staff never decide on a card of their own household (D99), like photos (D89). */
export type StatusOutcome = "ok" | "not_found" | "invalid_transition" | "member_limit" | "own_card";

export interface MembershipStore {
  /** The school's calendar day ("aaaa-mm-dd") in its own time zone (SPECKS V23); null when not visible. */
  schoolToday(schoolId: string, actor: MembershipActor): Promise<string | null>;
  /** The card this CPF already holds in this school, if any (one card per school per person, D49). */
  holderByCpf(schoolId: string, cpfDigest: string, actor: MembershipActor): Promise<ExistingHolder>;
  /** ONE transaction: member + kind details + `member.create` audit. Runs as the actor's session (RLS). */
  insertMember(schoolId: string, input: MemberInput, cpf: { digest: string; sealed: string }, actor: MembershipActor): Promise<InsertOutcome>;
  /** ONE transaction: locked read, transition check, update and `member.status` audit. */
  setStatus(schoolId: string, memberId: string, status: MemberStatus, reason: string, actor: MembershipActor): Promise<StatusOutcome>;
  /** ONE transaction: the sealed CPF of a card in this school + the `member.cpf_reveal` audit; null when not visible. */
  revealCpf(schoolId: string, memberId: string, actor: MembershipActor): Promise<string | null>;
  /** ONE transaction: the login e-mail of the account behind a card of this school + the `member.email_reveal` audit; null when there is no card or no account. */
  revealEmail(schoolId: string, memberId: string, actor: MembershipActor): Promise<string | null>;
}

export interface ImportRequestMeta {
  kind: RegistrableKind;
  mode: ImportMode;
  filename: string;
  updateSuspended: boolean;
  total: number;
}

/** D135: what the apply transaction needs to write the guardians of the file. */
export interface ImportGuardianApply {
  /** Auth user id per canonical e-mail that had no account (created before the transaction). */
  accountIds: ReadonlyMap<string, string>;
  /** D121: only fictitious e-mails in the demo. */
  demo: boolean;
}

export interface ImportApplied {
  plan: ImportPlan;
  jobId: string | null;
  /** The guardian plan the transaction used (empty when the file names none). */
  guardianPlan?: GuardianPlan;
  /** Planned links that could not be written (no student or no account at that moment). */
  guardianSkipped?: number;
}

export interface ImportStore {
  /** Read-only snapshot for the dry run (actor's session, RLS). */
  snapshot(schoolId: string, kind: RegistrableKind, mode: ImportMode, rows: readonly ValidRow[], actor: MembershipActor): Promise<Snapshot>;
  /**
   * ONE transaction under the school's import lock: re-snapshot, re-plan with `planImport`, and —
   * only when the plan is not blocked — write members, details, the job, its errors and the audit.
   * With `guardians` (D135) the same transaction then creates the guardian accounts and links.
   */
  apply(schoolId: string, meta: ImportRequestMeta, rows: readonly ValidRow[], errors: readonly LineError[], sealed: ReadonlyMap<string, string>, actor: MembershipActor, guardians?: ImportGuardianApply): Promise<ImportApplied>;
}

/** Tamper-evident token proving a dry run of this exact file (HMAC, with expiry in the payload). */
export interface ImportTokens {
  sign(value: string): string;
  verify(token: string): string | null;
}

/** A member acting on their own card: both ids come from the active card profile, never from input. */
export interface MemberSelf {
  accountId: string;
  requestIp: string | null;
  memberId: string | null;
  schoolId: string | null;
}

export interface IssuedCard {
  /** 1-based position in the batch: the card got the code at `digests[ord - 1]`. */
  ord: number;
  memberId: string;
  fullName: string;
  memberCode: string;
  detail: string | null;
}

export interface ActivationCodeStore {
  /**
   * ONE statement (`app.issue_activation_codes`, as the actor's session): picks up to
   * `digests.length` eligible cards, stores the digests and writes the audit. "collision" when a
   * digest already exists (astronomically rare; the caller retries with fresh codes).
   */
  issue(schoolId: string, input: Omit<IssueCodesInput, "quantity">, digests: readonly string[], actor: MembershipActor): Promise<IssuedCard[] | "collision">;
}

/** Plaintext codes are generated here and never stored: only the HMAC digest reaches the DB. */
export interface ActivationCodeCrypto {
  generate(): string;
  digest(code: string): string;
}

/** Encrypts the value a member asked for (a name or a CPF is PII, D72). */
export interface RequestedValueSealer {
  seal(value: string): string;
  open(sealed: string): string;
}

/** What approving a request writes to the card, computed inside the review transaction. */
export type MemberCorrection =
  | { field: "full_name"; fullName: string }
  | { field: "cpf"; cpfDigest: string; cpfSealed: string }
  | { field: "birth_date"; birthDate: string };

export type ReviewOutcome = "ok" | "not_found" | "already_decided" | "cpf_taken" | "own_card";

export interface ChangeRequestStore {
  /**
   * Inserted as the member's own session: RLS allows only their own card. "field_pending" = this
   * field already has a pending request; "card_inactive" = the card is not active.
   */
  create(self: MemberSelf & { memberId: string; schoolId: string }, field: ChangeField, sealedValue: string): Promise<"ok" | "field_pending" | "card_inactive" | "forbidden">;
  /** ONE transaction: lock the pending request of this school, apply the correction, decide it, audit. */
  approve(schoolId: string, requestId: string, actor: MembershipActor, correction: (field: ChangeField, sealedValue: string) => MemberCorrection): Promise<ReviewOutcome>;
  /**
   * The sealed requested CPF of a PENDING request of this school (null otherwise), with the
   * `member.change_request_cpf_reveal` audit in the same transaction (D99).
   */
  revealRequestedCpf(schoolId: string, requestId: string, actor: MembershipActor): Promise<string | null>;
  /** ONE transaction: decide as rejected with the reason, audit. */
  reject(schoolId: string, requestId: string, reason: string, actor: MembershipActor): Promise<Exclude<ReviewOutcome, "cpf_taken">>;
}

/** The server image pipeline: decoded, auto-oriented, cropped 4:5 around the face, re-encoded without metadata. */
export type PortraitResult = { webp: Uint8Array } | "unreadable" | "too_small";

export interface PhotoProcessor {
  portrait(bytes: Uint8Array): Promise<PortraitResult>;
}

/** Photo files in the private bucket (Storage API only: SQL never deletes a file). */
export interface PhotoFiles {
  put(path: string, webp: Uint8Array): Promise<void>;
  remove(paths: readonly string[]): Promise<void>;
  /**
   * Deletes the files of rejected or replaced photos and of drafts that were replaced or are older
   * than DRAFT_TTL_MINUTES, and records it (draft rows go entirely). Never throws: a failure is logged
   * and the daily job retries. Returns how many files went.
   */
  purgeRetired(memberId?: string): Promise<number>;
  /** D177 — deletes the unsent draft(s) of one card (files, then rows); never touches a pending or approved photo. Throws on a Storage failure. */
  discardDrafts(memberId: string): Promise<void>;
  /** D177 — the same for every card the login opens (own, wards', minor dependents'), for the logout. Throws on a Storage failure. */
  discardHouseholdDrafts(accountId: string): Promise<void>;
  /** The file's bytes, or null when it is not in the bucket. */
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

export type MemberCard = MemberSelf & { memberId: string; schoolId: string };

/** Who asks for a photo file: a card holder (their own card) or school staff (their school). */
export interface PhotoViewer {
  accountId: string;
  /** D157: the account whose view budget is spent (the super admin in support mode, never the person being viewed). */
  budgetAccountId?: string | undefined;
  requestIp: string | null;
  memberId: string | null;
  schoolId: string | null;
}

export type DraftOutcome = { photoId: string } | "card_inactive" | "forbidden";
export type SubmitOutcome = "ok" | "not_found" | "draft_expired" | "card_inactive";
export type PhotoReviewOutcome = { memberId: string } | "not_found" | "already_decided" | "replaced" | "own_photo";

export interface PhotoStore {
  /**
   * ONE transaction as the member's session: inserts the draft (RLS: own card; the trigger checks the
   * card is active and replaces the previous draft), then runs `upload`. If the upload fails, the row
   * is rolled back; nothing is uploaded when the insert is refused.
   */
  createDraft(card: MemberCard, path: string, upload: () => Promise<void>): Promise<DraftOutcome>;
  /** The member confirms their own draft: it joins the school's queue and replaces a pending one. */
  submit(card: MemberCard, photoId: string): Promise<SubmitOutcome>;
  /** ONE transaction: lock the pending photo of this school, decide it, audit. Staff never decide their own. */
  review(schoolId: string, input: PhotoReviewInput, actor: MembershipActor): Promise<PhotoReviewOutcome>;
  /**
   * As the viewer's session (RLS) AND scoped explicitly: a photo of the viewer's own card, or a
   * submitted photo of the viewer's school. Rejected photos and deleted files are never served.
   */
  viewable(viewer: PhotoViewer, photoId: string): Promise<{ path: string; status: ViewablePhotoStatus } | null>;
}

export interface MembershipDeps {
  store: MembershipStore;
  cpf: CpfProtector;
  limiter: RateLimiter;
  events: SecurityEventSink;
  /** Product metrics (anonymous, no personal data). Optional so tests can omit it. */
  analytics?: Analytics;
  imports: ImportStore;
  /** D135: guardians named in the student sheet. Optional so tests can omit it. */
  guardians?: GuardianImportPort;
  tokens: ImportTokens;
  codes: ActivationCodeStore;
  codeCrypto: ActivationCodeCrypto;
  requests: ChangeRequestStore;
  requestedValue: RequestedValueSealer;
  photos: PhotoStore;
  photoFiles: PhotoFiles;
  images: PhotoProcessor;
  /** D121: demo mode refuses photo uploads. */
  demo?: boolean;
  /** A fresh random UUID (photo file names). */
  newId(): string;
  /** SHA-256 hex of the uploaded bytes. */
  hash(bytes: Uint8Array): string;
  now(): number;
}

// ---------------------------------------------------------------------------------------------
// Retention and erasure (D56–D60, D100): platform work, super admin only.
// ---------------------------------------------------------------------------------------------

/** The person behind an erasure. Only the super admin erases; the scheduled job acts as "system". */
export interface ErasureActor {
  accountId: string;
  requestIp: string | null;
  isSuperAdmin: boolean;
}

/** A card past its retention. Never the name or the CPF (D100). */
export interface RetentionCandidate {
  memberId: string;
  schoolName: string;
  memberCode: string;
  kind: "student" | "employee" | "dependent";
  status: MemberStatus;
  /** ISO timestamp of the end of the link. */
  closedAt: string;
}

export interface RetentionList {
  total: number;
  rows: RetentionCandidate[];
}

/**
 * `erased` counts the card plus the dependents that went with it; the files are still in the bucket
 * and `accountIds` are the login accounts left with no card and no role (their Auth users go after the commit).
 */
export type EraseOutcome = { erased: number; photoPaths: string[]; accountIds: string[] } | "not_found" | "not_due";

export type ErasureTarget = { memberId: string } | { memberCode: string };

export interface ErasureStore {
  /** Oldest first, at most `limit` rows, with the full count. */
  candidates(limit: number): Promise<RetentionList>;
  /**
   * ONE transaction (`app_private.erase_member`): tombstone, redemption snapshots nulled, the row
   * and its dependents deleted, `member.erase` audit. `actor` null = the scheduled job.
   */
  erase(target: ErasureTarget, reason: ErasureReason, justification: string | null, actor: Omit<ErasureActor, "isSuperAdmin"> | null): Promise<EraseOutcome>;
}

/** Deletes the login (Auth user, cascading to app.accounts) of someone erased. Returns how many it could not. */
export interface ErasedAccounts {
  remove(accountIds: readonly string[]): Promise<number>;
}

export interface ErasureDeps {
  erasures: ErasureStore;
  photoFiles: Pick<PhotoFiles, "remove">;
  accounts: ErasedAccounts;
  limiter: RateLimiter;
  events: SecurityEventSink;
}
