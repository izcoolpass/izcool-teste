/** D150 — what the browser can do about Web Push, decided from plain facts so it is unit-testable. */

export type PushSupport = "unsupported" | "needs_install" | "denied" | "ready";

export interface PushEnvironment {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** Opened from the home screen (installed app) instead of a browser tab. */
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: "default" | "granted" | "denied" | null;
}

const isIos = (e: PushEnvironment) => /iPhone|iPad|iPod/.test(e.userAgent) || (e.platform === "MacIntel" && e.maxTouchPoints > 1);

/** iOS only delivers Web Push to an installed app, and hides the push API in a Safari tab: that case comes first. */
export function detectPushSupport(e: PushEnvironment): PushSupport {
  if (isIos(e) && !e.standalone) return "needs_install";
  if (!e.hasServiceWorker || !e.hasPushManager || !e.hasNotification) return "unsupported";
  return e.permission === "denied" ? "denied" : "ready";
}

/** The VAPID public key (base64url) as the bytes `pushManager.subscribe` takes. */
export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The fields of the save action, from `PushSubscription.toJSON()`. Null when the browser handed back an incomplete subscription. */
export function subscriptionFields(json: { endpoint?: string; keys?: Record<string, string> }, userAgent: string): Record<string, string> | null {
  const { endpoint, keys } = json;
  if (!endpoint || !keys?.p256dh || !keys.auth) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent: userAgent.slice(0, 200) };
}

export function readEnvironment(): PushEnvironment {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches,
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    permission: "Notification" in window ? Notification.permission : null,
  };
}
