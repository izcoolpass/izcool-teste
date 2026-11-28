import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { newAccessCode, newLinkCode } from "@/shared/domain/counter-access";
import { serverEnv } from "../env";
import { digest } from "./pii";

/**
 * D139 — what the counter link needs from node: random codes (crypto.randomInt, uniform) and the two
 * HMACs. Each has its own domain, so a device token can never be replayed as a personal code.
 */
export const counterAccess = {
  linkCode: (): string => newLinkCode(randomInt),
  accessCode: (): string => newAccessCode(randomInt),
  /** HMAC(store ‖ normalised code): the same code in two stores gives two digests. */
  accessCodeDigest: (partnerId: string, normalised: string): string => digest(`${partnerId}:${normalised}`, serverEnv().PII_HMAC_KEY, "counter_access_code"),
  /** A 256-bit random token for the device cookie. */
  deviceToken: (): string => randomBytes(32).toString("base64url"),
  /** The database keeps this, never the token. */
  deviceTokenDigest: (token: string): string => digest(token, serverEnv().PII_HMAC_KEY, "counter_device"),
} as const;
