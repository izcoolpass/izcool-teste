import type { RateLimiter } from "@/modules/security";
import type { DeliveryOutcome, PushSubscriptionInput, SendTally } from "../domain/push";
import type { Viewer } from "./ports";

/** One device of an account, as the sender needs it. */
export interface DeviceSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A queued push (`is_push` and `sent_at null`) already claimed by this run, with the devices of its account. */
export interface DuePush {
  notificationId: string;
  title: string;
  body: string;
  deepLink: string | null;
  /** D155: the send (campaign) of this notice; null for rows written before it existed. */
  sendId: string | null;
  devices: DeviceSubscription[];
}

export interface DeliveryReport {
  /** Devices that took the message: `last_success_at` set, `failure_count` back to 0. */
  succeeded: string[];
  /** Devices that failed this time: `failure_count` + 1 (dropped at the limit). */
  failed: string[];
  /** Devices the push service said are gone (404 or 410): deleted. */
  gone: string[];
}

/** Sends one encrypted message; never throws, so one bad device cannot stop the run. */
export interface PushSender {
  send(device: DeviceSubscription, payload: string): Promise<DeliveryOutcome>;
}

/** The caller's own devices, as the caller's session (`app.save_push_subscription` / `app.remove_push_subscription`). */
export interface PushSubscriptionStore {
  save(viewer: Viewer, input: PushSubscriptionInput): Promise<void>;
  remove(viewer: Viewer, endpoint: string): Promise<boolean>;
}

/** The sender's side, on the privileged connection: no user owns the work. */
export interface PushDeliveryStore {
  /** ONE transaction: take up to `limit` due notices (`for update skip locked`), stamp `sent_at`, return them with their devices. */
  claimDue(limit: number): Promise<DuePush[]>;
  /** ONE transaction: the device bookkeeping and the per-send counters (`app_private.record_send_delivery`). */
  record(report: DeliveryReport, tallies: readonly SendTally[]): Promise<void>;
  /** Runs `app_private.queue_automatic_offer_pushes()`; returns how many notices it queued. */
  queueAutomatic(): Promise<number>;
}

export interface PushSubscriptionDeps {
  store: PushSubscriptionStore;
  limiter: RateLimiter;
}

export interface PushDeliveryDeps {
  store: PushDeliveryStore;
  /** Null when the VAPID keys are not configured: the use cases then do nothing. */
  sender: PushSender | null;
  /** D155: the signature that goes in the payload for a send id (HMAC; see infrastructure/push-signal.ts). */
  sign: (sendId: string) => string;
}

/** The public counters of "displayed" and "clicked", on the privileged connection (no account is involved). */
export interface PushSignalStore {
  record(sendId: string, signal: "displayed" | "clicked"): Promise<void>;
}

export interface PushSignalDeps {
  store: PushSignalStore;
  limiter: RateLimiter;
  verify: (sendId: string, sig: string) => boolean;
}
