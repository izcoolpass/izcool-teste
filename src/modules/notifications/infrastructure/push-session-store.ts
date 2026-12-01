import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { Viewer } from "../application/ports";
import type { PushSubscriptionStore } from "../application/push-ports";

const identity = (v: Viewer) => ({ accountId: v.accountId, requestIp: v.requestIp ?? undefined });

/** As the caller's own session: the session has no access to push_subscriptions, only to these two definer functions, which only touch rows of auth.uid(). */
export const pushSubscriptionStore: PushSubscriptionStore = {
  save: (viewer, input) =>
    withUserTransaction(identity(viewer), async (tx) => {
      await executorOf(tx).execute(
        sql`select app.save_push_subscription(${input.endpoint}::text, ${input.p256dh}::text, ${input.auth}::text, ${input.userAgent ?? null}::text)`,
      );
    }),

  remove: (viewer, endpoint) =>
    withUserTransaction(identity(viewer), async (tx) => {
      const [row] = await executorOf(tx).execute<{ removed: boolean }>(sql`select app.remove_push_subscription(${endpoint}::text) as removed`);
      return row?.removed === true;
    }),
};

/** Whether the person still wants promotions (`accounts.notification_prefs.promotions`, default on): when off, offer pushes are never queued for them. */
export async function promotionsEnabled(viewer: Viewer): Promise<boolean> {
  const [row] = await withUserTransaction(identity(viewer), async (tx) =>
    await executorOf(tx).execute<{ promotions: string | null }>(sql`select notification_prefs ->> 'promotions' as promotions from app.accounts where id = ${viewer.accountId}::uuid`),
  );
  return (row?.promotions ?? "true") === "true";
}
