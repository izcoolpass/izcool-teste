import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { rateLimiter } from "@/modules/security";
import { counterAccess } from "@/shared/infrastructure/crypto/counter-access";
import type { StoreCodeDeps } from "../application/store-code";
import { setStoreCodeSql, storeCodeStatusSql } from "./store-code-sql";

/** D159 — runs as the system with NO actor, like the counter link: the owner role is re-checked inside each statement's transaction. */
export function storeCodeDeps(): StoreCodeDeps {
  return {
    codes: {
      set: (ownerAccountId, partnerId, digest, requestIp) =>
        withSystemTransaction({ actorAccountId: null, requestIp: requestIp ?? undefined, purpose: "owner: counter store code" }, (tx) =>
          setStoreCodeSql(executorOf(tx), ownerAccountId, partnerId, digest)),
      status: (ownerAccountId, partnerId) =>
        withSystemTransaction({ actorAccountId: null, purpose: "owner: counter store code status" }, (tx) => storeCodeStatusSql(executorOf(tx), ownerAccountId, partnerId)),
    },
    newCode: counterAccess.accessCode,
    digest: counterAccess.accessCodeDigest,
    limiter: rateLimiter,
  };
}
