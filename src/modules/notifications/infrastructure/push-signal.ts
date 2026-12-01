import "server-only";
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/shared/infrastructure/env";

/**
 * D155 — the signature on a push payload's send id, so "displayed"/"clicked" cannot be forged for ids the server never pushed.
 * Key = HKDF(VAPID_PRIVATE_KEY, info "izcool push signal v1"): no new secret. Tag = first 16 bytes of HMAC-SHA256(sendId), base64url (22 characters).
 */
const INFO = "izcool push signal v1";
const TAG_BYTES = 16;

const keyOf = (secret: string) => Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), INFO, 32));

export function signSendId(sendId: string, secret: string): string {
  return createHmac("sha256", keyOf(secret)).update(sendId, "utf8").digest().subarray(0, TAG_BYTES).toString("base64url");
}

export function verifySendSignature(sendId: string, sig: string, secret: string): boolean {
  const expected = Buffer.from(signSendId(sendId, secret), "utf8");
  const given = Buffer.from(sig, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Null without VAPID keys: nothing is pushed then, and every signal is refused. */
const secret = (): string | null => serverEnv().VAPID_PRIVATE_KEY ?? null;

export const signSend = (sendId: string): string => {
  const key = secret();
  return key ? signSendId(sendId, key) : "";
};

export const verifySend = (sendId: string, sig: string): boolean => {
  const key = secret();
  return key !== null && verifySendSignature(sendId, sig, key);
};
