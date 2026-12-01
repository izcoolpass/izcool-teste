import { date, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app, createdAt } from "./common";

/** D152 — one row per NPS question asked (score null until answered); answering unlinks the notice, so a score never points to a person; privileged connection only. */
export const npsResponses = app.table("nps_responses", {
  id: uuid().primaryKey().defaultRandom(),
  notificationId: uuid().unique(),
  partnerId: uuid().notNull(),
  schoolId: uuid().notNull(),
  score: smallint(),
  answeredAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

/** D152 — when an account was last asked about a store (the 30-day rule), with no score; privileged connection only. */
export const npsAsks = app.table("nps_asks", {
  accountId: uuid().notNull(),
  partnerId: uuid().notNull(),
  askedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D153 — marker of the day-1 report notices: one row per report month, account and area; privileged connection only. */
export const monthlyReportNotices = app.table("monthly_report_notices", {
  reportMonth: date().notNull(),
  accountId: uuid().notNull(),
  area: text().notNull(),
  createdAt: createdAt(),
});
