import "server-only";
import { sendNotification } from "web-push";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import type { PushSender } from "../application/push-ports";
import { outcomeOfError, PUSH_TTL_SECONDS } from "../domain/push";

/** Null without VAPID keys (the alerts on the phone are then off). Logs only the HTTP status, never an endpoint or a key. */
export function webPushSender(): PushSender | null {
  const env = serverEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  const vapidDetails = { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  return {
    async send(device, payload) {
      try {
        await sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { TTL: PUSH_TTL_SECONDS, urgency: "normal", vapidDetails, timeout: 10_000 },
        );
        return "sent";
      } catch (error) {
        const outcome = outcomeOfError(error);
        if (outcome === "failed") log.warn("web push failed", { status: (error as { statusCode?: unknown }).statusCode ?? null });
        return outcome;
      }
    },
  };
}

/** Passed from the server component to the page's client leaf (no NEXT_PUBLIC variable); null = alerts off. */
export const vapidPublicKey = (): string | null => serverEnv().VAPID_PUBLIC_KEY ?? null;
