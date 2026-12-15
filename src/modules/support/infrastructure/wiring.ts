import "server-only";
import { after } from "next/server";
import { deliverOutbox, loadTargetContext, startImpersonation, type Actor } from "@/modules/identity";
import { rateLimiter, securityEvents } from "@/modules/security";
import { digest } from "@/shared/infrastructure/crypto/pii";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import type { SupportActor, SupportDeps } from "../application/ports";
import { privilegedClosureDesk } from "./privileged-closure-desk";
import { privilegedSupportAuth } from "./privileged-support-auth";
import { privilegedSupportStore } from "./privileged-support-store";

export function supportDeps(): SupportDeps {
  return {
    store: privilegedSupportStore,
    closures: privilegedClosureDesk,
    impersonation: {
      profilesOf: async (accountId) => (await loadTargetContext(accountId))?.profiles ?? [],
      start: (admin, targetId, profileKey, reason) => startImpersonation({ ...admin, requestIp: admin.requestIp ?? undefined }, targetId, profileKey, reason),
    },
    auth: privilegedSupportAuth,
    limiter: rateLimiter,
    events: securityEvents,
    digest: (value, domain) => digest(value, serverEnv().PII_HMAC_KEY, domain),
    // After the response is sent: the admin never waits on the e-mail API. Newest rows first, so the notice just queued is not behind an old backlog.
    deliverSoon: () => after(() => deliverOutbox(5, { newestFirst: true }).catch((e: unknown) => log.error("outbox kick failed", {}, e))),
  };
}

export function supportActor(actor: Actor): SupportActor {
  return {
    accountId: actor.accountId,
    email: actor.email,
    requestIp: actor.requestIp,
    isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin",
  };
}

/** D163 — the mark of "Encerramentos" in the admin menu. */
export async function closurePendingWork(actor: Actor): Promise<{ closureRequests: number }> {
  return { closureRequests: supportActor(actor).isSuperAdmin ? await privilegedClosureDesk.openCount() : 0 };
}
