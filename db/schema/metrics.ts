import { bigint, boolean, date, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app, appRole, updatedAt } from "./common";

/** D174 — totals per day, never a person. Keys come from src/shared/domain/metrics.ts. No session access. */
export const metricDaily = app.table("metric_daily", {
  day: date().notNull(),
  metric: text().notNull(),
  schoolId: uuid(),
  partnerId: uuid(),
  benefitId: uuid(),
  dimension: text().notNull().default(""),
  detail: text().notNull().default(""),
  value: bigint({ mode: "number" }).notNull(),
});

/** D174 — the days whose end-of-day snapshot was taken. */
export const metricDays = app.table("metric_days", {
  day: date().primaryKey(),
  collectedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** D174 — only what differs from the catalog's default, per role. */
export const metricVisibility = app.table("metric_visibility", {
  role: appRole().notNull(),
  metric: text().notNull(),
  dimension: text().notNull().default(""),
  visible: boolean().notNull(),
  updatedBy: uuid(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.role, t.metric, t.dimension] })]);
