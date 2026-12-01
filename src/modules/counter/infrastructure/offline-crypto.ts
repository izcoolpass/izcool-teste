import "server-only";
import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { safeEqual } from "@/shared/infrastructure/crypto/timing-safe";
import { serverEnv } from "@/shared/infrastructure/env";

/** D156 — the snapshot key and the code hash. The device computes the same HMAC with WebCrypto. */
export const newSnapshotKey = (): string => randomBytes(32).toString("base64url");
export const hashCode = (key: string, code: string): string => createHmac("sha256", Buffer.from(key, "base64url")).update(code).digest("base64url");

const SYNC_INFO = "izcool offline sync v1";

/** HKDF of the cookie key already in the ring (no new secret), with its own info string: it can never act as a cookie MAC. */
const syncMac = (cookieKey: string, deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string): string =>
  createHmac("sha256", Buffer.from(hkdfSync("sha256", Buffer.from(cookieKey, "base64"), Buffer.alloc(0), SYNC_INFO, 32)))
    .update(`${deviceId}\u0000${staffId}\u0000${issuedAt}\u0000${shiftEndsAt}`, "utf8").digest("base64url");

/** `<kid>.<base64url HMAC>`: the key id lets the ring rotate while a 24 h token is still out. */
export function signSyncToken(deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string): string {
  const env = serverEnv();
  const key = env.COOKIE_KEYS[env.COOKIE_ACTIVE_KID];
  if (!key) throw new Error(`unknown key id: ${env.COOKIE_ACTIVE_KID}`);
  return `${env.COOKIE_ACTIVE_KID}.${syncMac(key, deviceId, staffId, issuedAt, shiftEndsAt)}`;
}

export function verifySyncToken(token: string, deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string): boolean {
  const dot = token.lastIndexOf(".");
  const kid = token.slice(0, dot);
  const ring = serverEnv().COOKIE_KEYS;
  const key = dot > 0 && Object.hasOwn(ring, kid) ? ring[kid] : undefined;
  return typeof key === "string" && key !== "" && safeEqual(token.slice(dot + 1), syncMac(key, deviceId, staffId, issuedAt, shiftEndsAt));
}
