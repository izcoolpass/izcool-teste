import "server-only";
import { after } from "next/server";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { log } from "@/shared/infrastructure/logger";
import { notifyMissingPhotoSql } from "./photo-notice-sql";

async function write(memberIds: readonly string[]): Promise<void> {
  try {
    for (const id of memberIds) await withSystemTransaction({ actorAccountId: null, purpose: "counter: photo notice (D178)" }, (tx) => notifyMissingPhotoSql(executorOf(tx), id));
  } catch (error) {
    // A notice lost is never worth a delay or an error at the counter. No ids in the log.
    log.warn("photo notice not sent", { count: memberIds.length }, error);
  }
}

/** D178 — runs after the counter's answer, like the metrics; outside a request it runs at once. */
export const photoNotices = {
  send(memberIds: string[]) {
    try {
      after(() => write(memberIds));
    } catch {
      void write(memberIds);
    }
  },
};
