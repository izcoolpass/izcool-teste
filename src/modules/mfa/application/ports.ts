import type { RateLimiter, RatePeeker, SecurityEventSink } from "@/modules/security";

export interface MfaFactor {
  id: string;
  /** ISO timestamp from Auth. */
  createdAt: string;
}

export interface EnrollmentStart {
  factorId: string;
  /** `data:` URI of the QR code (SVG), ready for an <img src>. */
  qrSrc: string;
  /** The TOTP secret, for typing it into the app by hand. */
  secret: string;
}

/** `invalid`: Auth refused the code; `failed`: the check itself did not run (Auth down, throttled). */
export type VerifyOutcome = "ok" | "invalid" | "failed";

/** Supabase Auth MFA bound to the current request's cookies: a successful verify upgrades the session to aal2. */
export interface MfaSession {
  /** null when Auth could not be reached. Only TOTP factors are listed. */
  factors(): Promise<{ verified: MfaFactor[]; unverified: MfaFactor[] } | null>;
  removeUnverified(factorId: string): Promise<boolean>;
  enroll(): Promise<EnrollmentStart | null>;
  verify(factorId: string, code: string): Promise<VerifyOutcome>;
}

/** Auth Admin (service role): removes the factors of any account. Privileged. */
export interface MfaAdminAuth {
  deleteAllFactors(accountId: string): Promise<boolean>;
}

/** The recovery codes of an account, as digests. Each method is one transaction with its audit row inside. */
export interface MfaStore {
  codeSummary(accountId: string): Promise<{ unused: number; generatedAt: string | null }>;
  /** Replaces the account's codes, queues the notice mail and audits `account.mfa_enabled`. */
  enable(accountId: string, digests: readonly string[], ip: string | null): Promise<void>;
  /** Replaces the account's codes and audits `account.mfa_codes_regenerated`. */
  regenerate(accountId: string, digests: readonly string[], ip: string | null): Promise<void>;
  /** Marks one unused code as used; false when the digest is unknown or already used. */
  consumeRecoveryCode(accountId: string, digest: string): Promise<boolean>;
  /**
   * Marks every remaining code as used, ends every OTHER session of the account (`keepSessionId` is the
   * one that did the recovery), queues the notice mail and audits `account.mfa_recovered`: one transaction.
   */
  revokeRecoveryCodes(accountId: string, ip: string | null, keepSessionId: string | null): Promise<void>;
}

export interface MfaDeps {
  session: MfaSession;
  adminAuth: MfaAdminAuth;
  store: MfaStore;
  limiter: RateLimiter & RatePeeker;
  events: SecurityEventSink;
  /** Keyed digest of a canonical recovery code (domain "mfa_recovery"). */
  digest: (code: string) => string;
  randomBytes: (size: number) => Uint8Array;
}

export interface MfaActor {
  accountId: string;
  /** The current Auth session, kept alive when a recovery ends the others. */
  sessionId?: string | null;
}

export interface MfaRequest {
  ip: string | null;
  userAgent: string | null;
  /** Where this flow's pages live: "/admin/verificacao" (D120, the default) or "/verificacao" (D154, the other areas). */
  basePath?: string;
}

export const ADMIN_VERIFICATION_BASE = "/admin/verificacao";
export const basePathOf = (request: MfaRequest): string => request.basePath ?? ADMIN_VERIFICATION_BASE;
