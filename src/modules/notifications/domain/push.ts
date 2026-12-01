import { z } from "zod";
import { internalLink } from "./notification";

/** D150 — Web Push. Pure rules: the subscription DTO, the payload (no PII) and how a delivery answer is read. */

/** Push messages are kept by the push service at most this long (an offer pushed a day late is no longer news). */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;
/** Only notifications created in this window are pushed; older ones stay in the inbox only. */
export const PUSH_WINDOW_HOURS = 24;
/** A device that failed this many times in a row is dropped. */
export const PUSH_MAX_FAILURES = 10;
export const PUSH_FALLBACK_LINK = "/avisos";

/**
 * The server POSTs to the endpoint a browser hands over, so only the real push services are accepted (no SSRF to
 * an internal address): Chrome/Edge-on-Android/Brave/Samsung (FCM), Firefox (Mozilla autopush), Safari and
 * installed iPhone apps (Apple), Edge (WNS). Add a service here when a new one is needed.
 */
const PUSH_SERVICE_HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isPushServiceEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && PUSH_SERVICE_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

const endpoint = z
  .string()
  .trim()
  .max(1000, "Endereço de avisos longo demais.")
  .refine((v) => isPushServiceEndpoint(v), "Este navegador usa um serviço de avisos que ainda não aceitamos.");

const key = (min: number, max: number) => z.string().trim().regex(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}$`), "Chave de avisos inválida.");

export const pushSubscriptionInput = z.object({
  endpoint,
  /** The browser's public key (an uncompressed P-256 point: 87 characters in base64url). */
  p256dh: key(80, 100),
  /** The 16-byte auth secret (22 characters in base64url). */
  auth: key(16, 32),
  userAgent: z.string().trim().max(200).optional().transform((v) => (v ? v : undefined)),
});
export type PushSubscriptionInput = z.output<typeof pushSubscriptionInput>;

export const pushRemoveInput = z.object({ endpoint: z.string().trim().min(1).max(1000) });

/** What the service worker receives. No member name, no CPF: the store and offer title and an internal link. */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  /** D155: the send (campaign) id and its server signature; the worker echoes them to count "displayed" and "clicked" without knowing the person. */
  sid?: string;
  sig?: string;
}

export function pushPayload(notification: { title: string; body: string; deepLink: string | null; signal?: { sid: string; sig: string } | null }): string {
  const payload: PushPayload = {
    title: notification.title.slice(0, 120),
    body: notification.body.slice(0, 200),
    url: internalLink(notification.deepLink) ?? PUSH_FALLBACK_LINK,
    ...(notification.signal ? { sid: notification.signal.sid, sig: notification.signal.sig } : {}),
  };
  return JSON.stringify(payload);
}

/** D155 — what the service worker POSTs to /api/push/signal. */
export const pushSignalInput = z.object({
  sid: z.uuid(),
  sig: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  signal: z.enum(["displayed", "clicked"]),
});

export interface SendTally {
  sendId: string;
  targeted: number;
  delivered: number;
  failed: number;
  removed: number;
}

/** One entry per send: devices targeted and how each one ended (jobs without a send, like old rows, are left out). */
export function tallyBySend(jobs: readonly { sendId: string | null; outcome: DeliveryOutcome }[]): SendTally[] {
  const bySend = new Map<string, SendTally>();
  for (const { sendId, outcome } of jobs) {
    if (!sendId) continue;
    const t = bySend.get(sendId) ?? { sendId, targeted: 0, delivered: 0, failed: 0, removed: 0 };
    t.targeted += 1;
    if (outcome === "sent") t.delivered += 1;
    else if (outcome === "gone") t.removed += 1;
    else t.failed += 1;
    bySend.set(sendId, t);
  }
  return [...bySend.values()];
}

export type DeliveryOutcome = "sent" | "gone" | "failed";

/** 404 and 410 mean the browser unsubscribed or the subscription expired: delete it. Anything else is a failure to count. */
export function outcomeOfError(error: unknown): DeliveryOutcome {
  const status = typeof error === "object" && error !== null && "statusCode" in error ? (error as { statusCode: unknown }).statusCode : null;
  return status === 404 || status === 410 ? "gone" : "failed";
}
