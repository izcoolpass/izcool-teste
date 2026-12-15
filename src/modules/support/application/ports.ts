import type { DigestDomain, Profile } from "@/modules/identity";
import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { MemberCode } from "@/shared/domain/member-code";
import type { AccountStatus } from "../domain/support";
import type { ClosureDesk } from "./closure-ports";

export interface SupportActor {
  accountId: string;
  /** The admin's own login e-mail: the password they type is checked against it. */
  email: string;
  requestIp: string | null;
  isSuperAdmin: boolean;
}

export type StoreActor = Pick<SupportActor, "accountId" | "requestIp">;

/** How the store looks accounts up (the CPF arrives already digested). */
export type AccountSearch =
  | { kind: "email"; value: string }
  | { kind: "cpf"; digest: string }
  | { kind: "code"; code: MemberCode }
  | { kind: "name"; value: string };

/** A search hit. Never carries a CPF. */
export interface AccountSummary {
  id: string;
  fullName: string;
  email: string;
  status: AccountStatus;
  roles: string[];
  memberCount: number;
  /** ISO-8601 creation time. */
  createdAt: string;
}

export interface AccountRole {
  /** The role assignment id (a stable React key: one person can hold the same role in two scopes). */
  id: string;
  role: string;
  status: string;
  scopeName: string | null;
}

export interface AccountCard {
  id: string;
  schoolName: string;
  memberCode: string;
  kind: string;
  status: string;
}

export interface AccountSecurityEvent {
  id: string;
  kind: string;
  severity: string;
  at: string;
  path: string | null;
}

export interface AccountAuditEntry {
  id: string;
  action: string;
  at: string;
  actorName: string | null;
  /** True when the account is the actor of the entry (false: the account is the subject). */
  asActor: boolean;
}

export interface AccountDetail {
  id: string;
  fullName: string;
  email: string;
  status: AccountStatus;
  createdAt: string;
  lastSignInAt: string | null;
  emailChangedAt: string | null;
  activeSessions: number;
  isSuperAdmin: boolean;
  roles: AccountRole[];
  cards: AccountCard[];
  securityEvents: AccountSecurityEvent[];
  auditEntries: AccountAuditEntry[];
}

export interface SupportTarget {
  id: string;
  fullName: string;
  email: string;
  status: AccountStatus;
  isSuperAdmin: boolean;
}

export type EmailChangeOutcome = "ok" | "same" | "taken" | "not_found";
export type StatusOutcome = "ok" | "same" | "not_found" | "self" | "last_super_admin" | "invited";

export interface UnlockReport {
  /** Rate-limit rows removed (login, recovery, password and e-mail change buckets, counter PIN). */
  limitRows: number;
  /** Store attendants whose failed-PIN count or lock was reset. */
  attendantsReset: number;
}

/** What `unlockAttempts` clears: raw rate-limit keys (the adapter digests them) and the stores to reset. */
export interface UnlockPlan {
  keys: ReadonlyArray<{ bucket: string; key: string }>;
  partnerIds: readonly string[];
}

/** One page of the account list, newest first; `page` is the clamped page actually returned. */
export interface AccountPage {
  rows: AccountSummary[];
  total: number;
  page: number;
  pageCount: number;
}

export interface SupportStore {
  search(query: AccountSearch): Promise<AccountSummary[]>;
  /** The paginated list (newest first), optionally narrowed by the same search as `search`. */
  list(filter: AccountSearch | null, page: number): Promise<AccountPage>;
  detail(accountId: string): Promise<AccountDetail | null>;
  target(accountId: string): Promise<SupportTarget | null>;
  /** Whether ANOTHER account already has this e-mail (canonical form, D114). */
  emailTaken(email: string, exceptAccountId: string): Promise<boolean>;
  /** Partner ids of the account's active store roles (for the counter lock). */
  partnerIdsOf(accountId: string): Promise<string[]>;
  /** Client IPs seen on failed or blocked logins of this account (by its non-reversible tag) in the last day. */
  recentLoginIps(subjectTag: string): Promise<string[]>;
  /** ONE transaction: the audit row (support.password_reset). */
  recordPasswordReset(accountId: string, reason: string, actor: StoreActor): Promise<void>;
  /** ONE transaction: sessions deleted + audit. Returns how many sessions ended. */
  signOutEverywhere(accountId: string, reason: string, actor: StoreActor): Promise<{ sessions: number }>;
  /** ONE transaction (SQL function): account, cards, audit, sessions, outbox notice. */
  changeEmail(accountId: string, email: string, reason: string, actor: StoreActor): Promise<EmailChangeOutcome>;
  /** ONE transaction (SQL function): status, sessions when suspending, audit. */
  setStatus(accountId: string, status: "active" | "suspended", reason: string, actor: StoreActor): Promise<StatusOutcome>;
  /** ONE transaction: retires pending invites, queues a new one, audit. */
  resendInvite(accountId: string, reason: string, actor: StoreActor): Promise<"queued" | "not_invited">;
  /** ONE transaction: deletes the buckets, resets attendants, audit. */
  unlockAttempts(accountId: string, plan: UnlockPlan, reason: string, actor: StoreActor): Promise<UnlockReport>;
}

export interface SupportAuth {
  /** Re-authenticates the admin on a throwaway session (nothing is touched in the caller's cookies). */
  confirmPassword(email: string, password: string): Promise<"ok" | "wrong" | "rate_limited">;
  /** The normal recovery e-mail; the link is never returned (D71). Failures are logged by the adapter. */
  sendRecovery(email: string): Promise<void>;
  /** Moves the Auth user to a new, confirmed e-mail. */
  setEmail(accountId: string, email: string): Promise<"ok" | "taken" | "invalid" | "error">;
}

/** D157: the window lives in the identity module (the request guard reads it); support only opens it. */
export interface ImpersonationPort {
  /** The account's profiles as the account itself sees them. */
  profilesOf(accountId: string): Promise<readonly Profile[]>;
  /** ONE transaction (SQL function, as the admin): replaces the admin's open window, opens the new one, audits. Returns the window id. */
  start(admin: { accountId: string; sessionId: string; requestIp: string | null }, targetId: string, profileKey: string, reason: string): Promise<string>;
}

export interface SupportDeps {
  store: SupportStore;
  /** D163: the account closure requests. */
  closures: ClosureDesk;
  impersonation: ImpersonationPort;
  auth: SupportAuth;
  limiter: RateLimiter;
  events: SecurityEventSink;
  digest: (value: string, domain: DigestDomain) => string;
  /** Delivers queued outbox work after the response (best effort; cron retries the rest). */
  deliverSoon: () => void;
}
