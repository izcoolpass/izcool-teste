import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { notifyNetworkCapacitySql } from "./network-capacity-sql";

/** D181, for the cron route: a step of the `maintenance` job, in its own transaction. */
export function notifyNetworkCapacity(): Promise<{ notified: number; cleared: number }> {
  return withSystemTransaction({ actorAccountId: null, purpose: "cron: network capacity notices" }, (tx) => notifyNetworkCapacitySql(executorOf(tx)));
}
