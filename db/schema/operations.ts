import { bigint, boolean, date, inet, integer, jsonb, numeric, primaryKey, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  app, billingCycle, createdAt, denyReason, memberKind, notificationKind, outboxStatus, paymentStatus, redemptionMethod,
  redemptionStatus, securitySeverity, subscriptionKind, subscriptionStatus, updatedAt, valueMode,
} from "./common";

/** Partitioned by month; the physical PK is (id, created_at). */
export const redemptions = app.table("redemptions", {
  id: uuid().notNull().defaultRandom(),
  createdAt: createdAt(),
  schoolId: uuid().notNull(),
  partnerId: uuid().notNull(),
  locationId: uuid(),
  benefitId: uuid(),
  memberId: uuid(),
  memberKind: memberKind(),
  memberCode: text(),
  staffId: uuid().notNull(),
  method: redemptionMethod().notNull(),
  status: redemptionStatus().notNull(),
  denyReason: denyReason(),
  purchaseAmount: numeric({ precision: 10, scale: 2 }),
  discountAmount: numeric({ precision: 10, scale: 2 }).notNull().default("0"),
  savedAmount: numeric({ precision: 10, scale: 2 }).notNull().default("0"),
  valueMode: valueMode(),
  photoConfirmed: boolean().notNull().default(false),
  courtesy: boolean().notNull().default(false),
  courtesyReason: denyReason(),
  cancelledBy: uuid(),
  cancelledAt: timestamp({ withTimezone: true }),
  cancelReason: text(),
  offlineValidated: boolean().notNull().default(false),
  syncedAt: timestamp({ withTimezone: true }),
});

/** D173 — one row per daily job, overwritten at every run. No session access. */
export const jobStatus = app.table("job_status", {
  job: text().primaryKey(),
  trackedSince: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastRunAt: timestamp({ withTimezone: true }),
  lastOkAt: timestamp({ withTimezone: true }),
  lastError: text(),
});

export const courtesyGrants = app.table("courtesy_grants", {
  memberId: uuid().primaryKey(),
  redemptionId: uuid().notNull(),
  redemptionCreatedAt: timestamp({ withTimezone: true }).notNull(),
  grantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D178 — when a card was last told about a counter refusal for its photo (one round per 7 days). No session access. */
export const counterPhotoNotices = app.table("counter_photo_notices", {
  memberId: uuid().primaryKey(),
  notifiedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D181 — which notices a network administrator wants, per network. No row = all on. A session reads and writes only its own rows. */
export const networkNoticePrefs = app.table("network_notice_prefs", {
  accountId: uuid().notNull(),
  networkId: uuid().notNull(),
  unitStatus: boolean().notNull().default(true),
  capacity: boolean().notNull().default(true),
  monthlySummary: boolean().notNull().default(true),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.accountId, t.networkId] })]);

/** D181 — institutions already told that they are near the member limit; cleared when they drop below it. No session access. */
export const networkCapacityNotices = app.table("network_capacity_notices", {
  schoolId: uuid().primaryKey(),
  networkId: uuid().notNull(),
  notifiedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D181 — marker of the month's network summary, one row per month, account and network. No session access. */
export const networkMonthlyNotices = app.table("network_monthly_notices", {
  reportMonth: date().notNull(),
  accountId: uuid().notNull(),
  networkId: uuid().notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.reportMonth, t.accountId, t.networkId] })]);

export const redemptionAttempts = app.table("redemption_attempts", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  createdAt: createdAt(),
  partnerId: uuid().notNull(),
  staffId: uuid().notNull(),
  inputDigest: text().notNull(),
  method: redemptionMethod().notNull(),
  found: boolean().notNull(),
  ip: inet(),
});

export const notifications = app.table("notifications", {
  id: uuid().primaryKey().defaultRandom(),
  accountId: uuid().notNull(),
  schoolId: uuid(),
  /** The card the notice is about (photo, correction, status); null = the whole account. Shown only in that card's profile. */
  memberId: uuid(),
  kind: notificationKind().notNull(),
  title: text().notNull(),
  body: text().notNull(),
  deepLink: text(),
  isPush: boolean().notNull().default(false),
  sentAt: timestamp({ withTimezone: true }),
  readAt: timestamp({ withTimezone: true }),
  /** D155: the send (campaign) this row belongs to; every is_push row carries one. */
  sendId: uuid(),
  createdAt: createdAt(),
});

/** D145 — what a school sent; the audit row carries only the count and audience. */
export const schoolNotices = app.table("school_notices", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  createdBy: uuid(),
  title: text().notNull(),
  audience: text().notNull(),
  recipientCount: integer().notNull(),
  withPush: boolean().notNull().default(false),
  sendId: uuid(),
  createdAt: createdAt(),
});

/** D155 — one row per send with its aggregate counters (never tied to a person). No session access. */
export const notificationSends = app.table("notification_sends", {
  id: uuid().primaryKey().defaultRandom(),
  source: text().$type<"system" | "platform_notice" | "school_notice" | "offer" | "birthday" | "winback" | "offline">().notNull(),
  schoolId: uuid(),
  partnerId: uuid(),
  benefitId: uuid(),
  createdBy: uuid(),
  title: text().notNull(),
  audience: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  recipients: integer().notNull().default(0),
  pushQueued: integer().notNull().default(0),
  skippedCap: integer().notNull().default(0),
  devicesTargeted: integer().notNull().default(0),
  delivered: integer().notNull().default(0),
  failed: integer().notNull().default(0),
  removed: integer().notNull().default(0),
  displayed: integer().notNull().default(0),
  clicked: integer().notNull().default(0),
});

/** D155 — single-row platform switches for push (pause per source or all, maximum weekly cap). */
export const platformPushSettings = app.table("platform_push_settings", {
  id: boolean().primaryKey().default(true),
  pausedAll: boolean().notNull().default(false),
  pausedSources: text().array().notNull().default([]),
  maxWeeklyCap: smallint().notNull().default(7),
  updatedBy: uuid(),
  updatedAt: updatedAt(),
});

export type OutboxTopic = "auth.invite" | "auth.recovery" | "auth.verify_email" | "email.notice";

export const outbox = app.table("outbox", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  topic: text().$type<OutboxTopic>().notNull(),
  payload: jsonb().$type<Record<string, unknown>>().notNull(),
  dedupeKey: text(),
  status: outboxStatus().notNull().default("pending"),
  attempts: smallint().notNull().default(0),
  nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastError: text(),
  createdAt: createdAt(),
  processedAt: timestamp({ withTimezone: true }),
});

/** Partitioned by month; written only through app.write_audit(). */
export const auditLogs = app.table("audit_logs", {
  id: uuid().notNull().defaultRandom(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
  seq: bigint({ mode: "number" }).notNull(),
  actorAccountId: uuid(),
  schoolId: uuid(),
  partnerId: uuid(),
  action: text().notNull(),
  entity: text().notNull(),
  entityId: uuid(),
  before: jsonb(),
  after: jsonb(),
  justification: text(),
  ip: inet(),
  prevHash: text().notNull(),
  rowHash: text().notNull(),
});

export const securityEvents = app.table("security_events", {
  id: uuid().primaryKey().defaultRandom(),
  kind: text().notNull(),
  severity: securitySeverity().notNull().default("info"),
  statusCode: smallint(),
  fingerprint: text().notNull(),
  actorAccountId: uuid(),
  schoolId: uuid(),
  partnerId: uuid(),
  ip: inet(),
  userAgent: text(),
  method: text(),
  path: text(),
  message: text(),
  digest: text(),
  metadata: jsonb().$type<Record<string, unknown>>().notNull(),
  occurrences: integer().notNull().default(1),
  firstSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp({ withTimezone: true }),
  resolvedBy: uuid(),
});

export const rateLimitHits = app.table("rate_limit_hits", {
  bucket: text().notNull(),
  keyDigest: text().notNull(),
  windowStart: timestamp({ withTimezone: true }).notNull(),
  hits: integer().notNull().default(1),
});

export const subscriptions = app.table("subscriptions", {
  id: uuid().primaryKey().defaultRandom(),
  kind: subscriptionKind().notNull(),
  schoolId: uuid().notNull(),
  holderMemberId: uuid(),
  payerAccountId: uuid(),
  gateway: text().notNull().default("asaas"),
  gatewayCustomerId: text(),
  gatewaySubscriptionId: text(),
  amount: numeric({ precision: 10, scale: 2 }).notNull(),
  cycle: billingCycle().notNull(),
  status: subscriptionStatus().notNull().default("trialing"),
  trialEndsAt: timestamp({ withTimezone: true }),
  currentPeriodEnd: timestamp({ withTimezone: true }),
  cancelledAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const payments = app.table("payments", {
  id: uuid().primaryKey().defaultRandom(),
  subscriptionId: uuid().notNull(),
  gatewayPaymentId: text().notNull(),
  amount: numeric({ precision: 10, scale: 2 }).notNull(),
  status: paymentStatus().notNull(),
  dueDate: date().notNull(),
  paidAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const webhookEvents = app.table("webhook_events", {
  id: uuid().primaryKey().defaultRandom(),
  provider: text().notNull(),
  eventId: text().notNull(),
  payloadDigest: text().notNull(),
  status: text().notNull().default("received"),
  receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp({ withTimezone: true }),
});

/** D120 — keyed digests of an account's recovery codes; no session policy, privileged connection only. */
export const mfaRecoveryCodes = app.table("mfa_recovery_codes", {
  id: uuid().primaryKey().defaultRandom(),
  accountId: uuid().notNull(),
  codeDigest: text().notNull(),
  createdAt: createdAt(),
  usedAt: timestamp({ withTimezone: true }),
});

/** D148 — the pending "delete my account" code of an account, as a keyed digest; privileged connection only. */
export const accountDeletionCodes = app.table("account_deletion_codes", {
  accountId: uuid().primaryKey(),
  codeDigest: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  attempts: smallint().notNull().default(0),
  createdAt: createdAt(),
});

/** D156 — one row per pending offline use ever synced; (partner_id, client_id) makes a replayed batch a no-op. No session access. */
export const offlineSyncReceipts = app.table("offline_sync_receipts", {
  partnerId: uuid().notNull(),
  clientId: uuid().notNull(),
  redemptionId: uuid(),
  result: text().$type<"approved" | "refused">().notNull(),
  reason: text(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.partnerId, t.clientId] })]);

/** D157 — one "see as this person" window (30 minutes, read only). No session access; only the impersonation_* definer functions touch it. */
export const impersonationSessions = app.table("impersonation_sessions", {
  id: uuid().primaryKey().defaultRandom(),
  adminAccountId: uuid().notNull(),
  adminSessionId: uuid().notNull(),
  targetAccountId: uuid().notNull(),
  profileKey: text().notNull(),
  reason: text().notNull(),
  startedAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  endedAt: timestamp({ withTimezone: true }),
  endReason: text().$type<"ended" | "expired" | "replaced" | "invalid">(),
});
