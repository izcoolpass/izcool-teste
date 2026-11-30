import { date, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app, createdAt } from "./common";

/** D152 — one row per NPS question asked (score null until answered); anonymous after erasure; privileged connection only. */
export const npsResponses = app.table("nps_responses", {
  id: uuid().primaryKey().defaultRandom(),
  notificationId: uuid().unique(),
  partnerId: uuid().notNull(),
  schoolId: uuid().notNull(),
  memberId: uuid(),
  score: smallint(),
  answeredAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

/** D153 — marker of the day-1 report notices: one row per report month, account and area; privileged connection only. */
export const monthlyReportNotices = app.table("monthly_report_notices", {
  reportMonth: date().notNull(),
  accountId: uuid().notNull(),
  area: text().notNull(),
  createdAt: createdAt(),
});
