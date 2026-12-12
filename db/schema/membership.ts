import { bigint, boolean, date, integer, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  app, changeField, citext, createdAt, dependentStatus, erasureReason, importKind, importMode, importStatus, memberKind,
  memberStatus, photoStatus, recordSource, relationship, reviewStatus, slotType, updatedAt,
} from "./common";

export const members = app.table("members", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  kind: memberKind().notNull(),
  /** Assigned by trigger; never written by the app. */
  memberCode: text().notNull(),
  accountId: uuid(),
  fullName: text().notNull(),
  cpfDigest: text().notNull(),
  cpfCiphertext: text().notNull(),
  birthDate: date().notNull(),
  email: citext(),
  phone: text(),
  status: memberStatus().notNull().default("active"),
  validUntil: date(),
  activatedAt: timestamp({ withTimezone: true }),
  closedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberPhotos = app.table("member_photos", {
  id: uuid().primaryKey().defaultRandom(),
  memberId: uuid().notNull(),
  schoolId: uuid().notNull(),
  storagePath: text().notNull(),
  status: photoStatus().notNull().default("draft"),
  rejectionReason: text(),
  rejectionNote: text(),
  reviewedBy: uuid(),
  reviewedAt: timestamp({ withTimezone: true }),
  isCurrent: boolean().notNull().default(true),
  submittedAt: timestamp({ withTimezone: true }),
  fileDeletedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const studentDetails = app.table("student_details", {
  memberId: uuid().primaryKey(),
  schoolId: uuid().notNull(),
  kind: memberKind().notNull().default("student"),
  enrollmentCode: text(),
  course: text(),
  classGroup: text(),
  source: recordSource().notNull().default("manual"),
  externalId: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const employeeDetails = app.table("employee_details", {
  memberId: uuid().primaryKey(),
  schoolId: uuid().notNull(),
  kind: memberKind().notNull().default("employee"),
  jobTitle: text(),
  department: text(),
  source: recordSource().notNull().default("manual"),
  externalId: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const activationCodes = app.table("activation_codes", {
  memberId: uuid().primaryKey(),
  schoolId: uuid().notNull(),
  codeDigest: text().notNull(),
  createdBy: uuid(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  usedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const changeRequests = app.table("change_requests", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  memberId: uuid().notNull(),
  requesterAccountId: uuid().notNull(),
  field: changeField().notNull(),
  requestedValueCiphertext: text().notNull(),
  status: reviewStatus().notNull().default("pending"),
  reason: text(),
  reviewedBy: uuid(),
  reviewedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const importJobs = app.table("import_jobs", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  kind: importKind().notNull(),
  mode: importMode().notNull(),
  status: importStatus().notNull(),
  filename: text(),
  total: integer().notNull().default(0),
  created: integer().notNull().default(0),
  updated: integer().notNull().default(0),
  reactivated: integer().notNull().default(0),
  unchanged: integer().notNull().default(0),
  closed: integer().notNull().default(0),
  suspended: integer().notNull().default(0),
  failed: integer().notNull().default(0),
  createdBy: uuid(),
  createdAt: createdAt(),
});

export const importJobErrors = app.table("import_job_errors", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  jobId: uuid().notNull(),
  line: integer().notNull(),
  field: text(),
  message: text().notNull(),
});

export const memberErasures = app.table("member_erasures", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  cpfDigest: text().notNull(),
  memberCode: text().notNull(),
  kind: memberKind().notNull(),
  reason: erasureReason().notNull(),
  erasedBy: uuid(),
  erasedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const dependentSlots = app.table("dependent_slots", {
  id: uuid().primaryKey().defaultRandom(),
  holderMemberId: uuid().notNull(),
  schoolId: uuid().notNull(),
  holderKind: memberKind().notNull().default("student"),
  slotIndex: smallint().notNull(),
  slotType: slotType().notNull(),
  cpfLockedUntil: timestamp({ withTimezone: true }),
  subscriptionId: uuid(),
  createdAt: createdAt(),
});

export const dependentLinks = app.table("dependent_links", {
  memberId: uuid().primaryKey(),
  schoolId: uuid().notNull(),
  kind: memberKind().notNull().default("dependent"),
  slotId: uuid().notNull(),
  holderMemberId: uuid().notNull(),
  relationship: relationship().notNull(),
  relationshipNote: text(),
  status: dependentStatus().notNull().default("pending"),
  decidedBy: uuid(),
  decidedAt: timestamp({ withTimezone: true }),
  rejectionReason: text(),
  requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: updatedAt(),
});

export const GUARDIAN_RELATIONSHIPS = ["mother", "father", "legal_guardian", "other"] as const;
export const GUARDIANSHIP_STATUSES = ["invited", "active", "revoked"] as const;

/** D134 — a guardian account linked to a student card. Written only by the app on the privileged connection. */
export const guardianships = app.table("guardianships", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  memberId: uuid().notNull(),
  memberKind: memberKind().notNull().default("student"),
  guardianAccountId: uuid().notNull(),
  guardianName: text().notNull(),
  relationship: text().$type<(typeof GUARDIAN_RELATIONSHIPS)[number]>().notNull(),
  status: text().$type<(typeof GUARDIANSHIP_STATUSES)[number]>().notNull().default("invited"),
  createdBy: uuid(),
  activatedAt: timestamp({ withTimezone: true }),
  revokedAt: timestamp({ withTimezone: true }),
  revokedBy: uuid(),
  revokeReason: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const GUARDIAN_REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

/** D136 — a signed-in account asks to become a guardian of a student; the school decides. Written only by the app on the privileged connection. */
export const guardianRequests = app.table("guardian_requests", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  memberId: uuid().notNull(),
  memberKind: memberKind().notNull().default("student"),
  requesterAccountId: uuid().notNull(),
  requesterName: text().notNull(),
  requesterEmailMasked: text().notNull(),
  relationship: text().$type<(typeof GUARDIAN_RELATIONSHIPS)[number]>().notNull(),
  status: text().$type<(typeof GUARDIAN_REQUEST_STATUSES)[number]>().notNull().default("pending"),
  decidedBy: uuid(),
  decidedAt: timestamp({ withTimezone: true }),
  decisionReason: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** D160 — a holder asks to free a slot still locked after a removal. Written only on the privileged connection. */
export const dependentSlotRequests = app.table("dependent_slot_requests", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid().notNull(),
  slotId: uuid().notNull(),
  holderMemberId: uuid().notNull(),
  removedMemberId: uuid().notNull(),
  lockUntil: timestamp({ withTimezone: true }).notNull(),
  reason: text().notNull(),
  /** pending · approved · rejected (CHECK in the database). */
  status: text().notNull().default("pending"),
  decisionReason: text(),
  requestedBy: uuid(),
  decidedBy: uuid(),
  decidedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});
