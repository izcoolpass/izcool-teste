import "server-only";
import { deliverPendingPush as deliver, queueAutomaticOfferPushes as queue, recordPushSignal as recordSignal } from "../application/push";
import type { PushDeliveryDeps, PushSignalDeps, PushSubscriptionDeps } from "../application/push-ports";
import { rateLimiter } from "@/modules/security";
import { privilegedPushStore } from "./privileged-push-store";
import { privilegedSignalStore } from "./privileged-signal-store";
import { signSend, verifySend } from "./push-signal";
import { pushSubscriptionStore } from "./push-session-store";
import { webPushSender } from "./web-push-sender";

export function pushSubscriptionDeps(): PushSubscriptionDeps {
  return { store: pushSubscriptionStore, limiter: rateLimiter };
}

/** The sender is null (every use case no-ops) until the VAPID keys are set. */
function pushDeliveryDeps(): PushDeliveryDeps {
  return { store: privilegedPushStore, sender: webPushSender(), sign: signSend };
}

/** D150 — called by `after()` in the offer actions and by the cron route. Returns `{ skipped: "push_not_configured" }` without VAPID keys. */
export const deliverPendingPush = (limit = 100) => deliver(pushDeliveryDeps(), limit);

/** D150 — daily, from the cron route: birthday and win-back offers. */
export const queueAutomaticOfferPushes = () => queue(pushDeliveryDeps());

/** D155 — the public route's use case: the service worker's "displayed"/"clicked" for a signed send id. */
export const recordPushSignal = (raw: unknown, ip: string | null) => {
  const deps: PushSignalDeps = { store: privilegedSignalStore, limiter: rateLimiter, verify: verifySend };
  return recordSignal(deps, raw, ip);
};
