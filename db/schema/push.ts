import { integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app, createdAt } from "./common";

/**
 * D150 — one row per browser or device of an account. The account FK is ON DELETE CASCADE on purpose:
 * erasing an account (D148) takes its devices away. No session reads or writes the table; the sender uses the privileged connection.
 */
export const pushSubscriptions = app.table("push_subscriptions", {
  id: uuid().primaryKey().defaultRandom(),
  accountId: uuid().notNull(),
  endpoint: text().notNull().unique(),
  p256dh: text().notNull(),
  authSecret: text().notNull(),
  userAgent: text(),
  createdAt: createdAt(),
  lastSuccessAt: timestamp({ withTimezone: true }),
  failureCount: integer().notNull().default(0),
});
