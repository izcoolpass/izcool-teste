import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { PushSignalStore } from "../application/push-ports";

/** Public, anonymous counter bump: the input was verified (signature) and zod-checked before it gets here. An unknown id is a no-op in SQL. */
export const privilegedSignalStore: PushSignalStore = {
  record: (sendId, signal) =>
    withSystemTransaction({ actorAccountId: null, purpose: "push: count displayed or clicked" }, async (tx) => {
      await executorOf(tx).execute(sql`select app_private.record_send_signal(${sendId}::uuid, ${signal}::text)`);
    }),
};
