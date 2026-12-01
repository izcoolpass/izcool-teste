import "server-only";
import { deliverPendingPush as deliver, queueAutomaticOfferPushes as queue } from "../application/push";
import type { PushDeliveryDeps, PushSubscriptionDeps } from "../application/push-ports";
import { rateLimiter } from "@/modules/security";
import { privilegedPushStore } from "./privileged-push-store";
import { pushSubscriptionStore } from "./push-session-store";
import { webPushSender } from "./web-push-sender";

export function pushSubscriptionDeps(): PushSubscriptionDeps {
  return { store: pushSubscriptionStore, limiter: rateLimiter };
}

/** The sender is null (every use case no-ops) until the VAPID keys are set. */
function pushDeliveryDeps(): PushDeliveryDeps {
  return { store: privilegedPushStore, sender: webPushSender() };
}

/** D150 — called by `after()` in the offer actions and by the cron route. Returns `{ skipped: "push_not_configured" }` without VAPID keys. */
export const deliverPendingPush = (limit = 100) => deliver(pushDeliveryDeps(), limit);

/** D150 — daily, from the cron route: birthday and win-back offers. */
export const queueAutomaticOfferPushes = () => queue(pushDeliveryDeps());
