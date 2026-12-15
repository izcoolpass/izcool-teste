import { boolean, char, integer, jsonb, numeric, primaryKey, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  app, benefitAudience, benefitStatus, citext, createdAt, discountType, limitRule, limitScope, offerType, partnerStatus,
  partnershipStatus, reviewStatus, staffStatus, updatedAt,
} from "./common";

export const partnerCategories = app.table("partner_categories", {
  id: text().primaryKey(),
  name: text().notNull(),
  icon: text().notNull(),
  sortOrder: smallint().notNull().default(0),
});

export const partners = app.table("partners", {
  id: uuid().primaryKey().defaultRandom(),
  tradeName: text().notNull(),
  legalName: text(),
  cnpj: text(),
  categoryId: text().notNull(),
  description: text(),
  logoPath: text(),
  coverPath: text(),
  phone: text(),
  whatsapp: text(),
  instagram: text(),
  website: text(),
  avgTicket: numeric({ precision: 10, scale: 2 }),
  status: partnerStatus().notNull().default("pending"),
  /** D156: only the super admin turns it on (app.set_partner_offline_counter). */
  offlineCounterEnabled: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type OpeningHours = Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", Array<[string, string]>>>;

export const partnerLocations = app.table("partner_locations", {
  id: uuid().primaryKey().defaultRandom(),
  partnerId: uuid().notNull(),
  label: text().notNull(),
  address: text().notNull(),
  streetNumber: text(),
  complement: text(),
  neighborhood: text(),
  city: text().notNull(),
  state: char({ length: 2 }).notNull(),
  postalCode: text(),
  lat: numeric({ precision: 9, scale: 6 }),
  lng: numeric({ precision: 9, scale: 6 }),
  openingHours: jsonb().$type<OpeningHours>().notNull(),
  isPrimary: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const partnerStaff = app.table("partner_staff", {
  id: uuid().primaryKey().defaultRandom(),
  partnerId: uuid().notNull(),
  locationId: uuid(),
  displayName: citext().notNull(),
  /** Never readable by a session (column grant); only the counter engine compares it. */
  pinDigest: text().notNull(),
  /** D169 — the same PIN sealed by the app; leaves the database only through `app.reveal_staff_pin` (owner, audited). */
  pinCiphertext: text(),
  status: staffStatus().notNull().default("active"),
  failedAttempts: smallint().notNull().default(0),
  lockedUntil: timestamp({ withTimezone: true }),
  lastUsedAt: timestamp({ withTimezone: true }),
  /** D139 — HMAC(store ‖ personal code). Never readable by a session (column grant). */
  accessCodeDigest: text(),
  accessCodeSetAt: timestamp({ withTimezone: true }),
  /** D166 — when the attendant last opened Parcerias; counter engine only. */
  offersSeenAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** D139 — the store's counter link `/balcao/<code>`: one active per store; the code is not the secret, so it is readable. */
export const counterLinks = app.table("counter_links", {
  id: uuid().primaryKey().defaultRandom(),
  partnerId: uuid().notNull(),
  code: text().notNull(),
  createdBy: uuid(),
  createdAt: createdAt(),
  revokedAt: timestamp({ withTimezone: true }),
});

/** D139 — a browser released on a link. Only the HMAC of its cookie token is stored (never readable by a session). */
export const counterDevices = app.table("counter_devices", {
  id: uuid().primaryKey().defaultRandom(),
  partnerId: uuid().notNull(),
  linkId: uuid().notNull(),
  tokenDigest: text().notNull(),
  label: text(),
  createdAt: createdAt(),
  lastUsedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp({ withTimezone: true }),
  /** D159 — released FOR THE STORE with its activation code; null = an old per-attendant device (not enrolled). */
  storeEnrolledAt: timestamp({ withTimezone: true }),
});

/** D159 — the store's one activation code, kept only as HMAC(store ‖ code). Privileged connection only. */
export const counterStoreCodes = app.table("counter_store_codes", {
  partnerId: uuid().primaryKey(),
  codeDigest: text().notNull(),
  setBy: uuid(),
  setAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D139 — which attendants released themselves on which device. */
export const counterDeviceStaff = app.table("counter_device_staff", {
  deviceId: uuid().notNull(),
  staffId: uuid().notNull(),
  partnerId: uuid().notNull(),
  enrolledAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp({ withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.deviceId, t.staffId] })]);

export const partnerships = app.table("partnerships", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  partnerId: uuid().notNull(),
  status: partnershipStatus().notNull().default("pending"),
  invitedBy: uuid(),
  acceptedBy: uuid(),
  startedAt: timestamp({ withTimezone: true }),
  endedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  /** D142: why it was paused or ended (cleared when active again), since when, and by which side. */
  statusReason: text(),
  statusChangedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  statusChangedBy: text(),
});

/** D142: one row per status change; written by triggers, read only on the privileged connection. */
export const partnershipStatusHistory = app.table("partnership_status_history", {
  id: uuid().primaryKey().defaultRandom(),
  partnerId: uuid().notNull(),
  partnershipId: uuid(),
  schoolId: uuid(),
  status: text().notNull(),
  previous: text(),
  changedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  changedBy: uuid(),
  source: text().notNull().default("trigger"),
  reason: text(),
  side: text(),
});

export const benefits = app.table("benefits", {
  id: uuid().primaryKey().defaultRandom(),
  partnershipId: uuid().notNull(),
  schoolId: uuid().notNull(),
  partnerId: uuid().notNull(),
  title: text().notNull(),
  description: text(),
  terms: text(),
  offerType: offerType().notNull().default("permanente"),
  discountType: discountType().notNull(),
  discountValue: numeric({ precision: 10, scale: 2 }),
  /** Kept in step with `audiences` by a trigger; leaves in a later migration (D167). */
  audience: benefitAudience().notNull().default("todos"),
  /** D167 — the groups the offer is for (CHECK in the database). */
  audiences: text().array().notNull(),
  limitRule: limitRule().notNull().default("per_day"),
  limitQty: smallint().notNull().default(1),
  limitScope: limitScope().notNull().default("member"),
  cooldownHours: integer(),
  validWeekdays: smallint().array().notNull(),
  validFromTime: time(),
  validToTime: time(),
  startsAt: timestamp({ withTimezone: true }),
  endsAt: timestamp({ withTimezone: true }),
  maxRedemptions: integer(),
  redemptionsCount: integer().notNull().default(0),
  winbackDays: smallint(),
  progressiveEvery: smallint(),
  progressiveDiscountValue: numeric({ precision: 10, scale: 2 }),
  notifyMembers: boolean().notNull().default(false),
  approvalStatus: reviewStatus().notNull().default("pending"),
  status: benefitStatus().notNull().default("active"),
  createdBy: uuid(),
  reviewNote: text(),
  reviewedBy: uuid(),
  reviewedAt: timestamp({ withTimezone: true }),
  /** D150: set when the offer first went live and was announced (push queue); never re-announced. */
  announcedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
