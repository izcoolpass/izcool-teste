import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { rateLimiter, securityEvents } from "@/modules/security";
import { analytics } from "@/shared/infrastructure/analytics";
import type { OwnerCancelDeps } from "../application/owner-cancel";
import { ownerCancelSql } from "./counter-sql";

/**
 * Runs as the system with NO actor, like the counter: an owner id on the connection would make the
 * benefits guard refuse the stock return. The owner role is re-checked inside `ownerCancelSql`.
 */
export function ownerCancelDeps(): OwnerCancelDeps {
  return {
    cancel: (ownerAccountId, partnerId, redemptionId, reason, requestIp) =>
      withSystemTransaction({ actorAccountId: null, requestIp: requestIp ?? undefined, purpose: "owner: cancel use" }, (tx) =>
        ownerCancelSql(executorOf(tx), ownerAccountId, partnerId, redemptionId, reason)),
    limiter: rateLimiter,
    events: securityEvents,
    analytics: analytics(),
  };
}
