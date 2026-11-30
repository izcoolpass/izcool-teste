import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * PII protection (D72): AES-256-GCM encryption with a key id for rotation, and HMAC-SHA256 digests
 * for equality lookups (CPF at the counter, activation codes, PINs, rate-limit keys).
 * Pure functions over explicit keys, so they are unit-testable; `pii()` binds them to the env.
 */
export type Keyring = Readonly<Record<string, string>>;

const VERSION = "v1";
const ALGO = "aes-256-gcm";
// Pinned so a truncated tag (forgery-friendly) is rejected instead of accepted.
const TAG_BYTES = 16;

function keyFor(ring: Keyring, kid: string): Buffer {
  // Own keys only: "constructor"/"__proto__" from a sealed value is an unknown kid, not a prototype member (OPS-8).
  const b64 = Object.hasOwn(ring, kid) ? ring[kid] : undefined;
  if (typeof b64 !== "string" || !b64) throw new Error(`unknown key id: ${kid}`);
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error(`key ${kid} must be 32 bytes`);
  return key;
}

/** Output: "v1:<kid>:<iv b64url>:<ciphertext b64url>:<tag b64url>". `aad` binds the value to its context. */
export function encrypt(plaintext: string, ring: Keyring, activeKid: string, aad = ""): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, keyFor(ring, activeKid), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, activeKid, iv.toString("base64url"), body.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(":");
}

export function decrypt(sealed: string, ring: Keyring, aad = ""): string {
  const [version, kid, iv, body, tag] = sealed.split(":");
  if (version !== VERSION || !kid || !iv || body === undefined || !tag) throw new Error("malformed ciphertext");
  const tagBytes = Buffer.from(tag, "base64url");
  if (tagBytes.length !== TAG_BYTES) throw new Error("malformed ciphertext");
  const decipher = createDecipheriv(ALGO, keyFor(ring, kid), Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tagBytes);
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

/** Key id of a sealed value (to find rows that still need re-encryption after a rotation). */
export function keyIdOf(sealed: string): string | undefined {
  return sealed.split(":")[1];
}

/**
 * Deterministic HMAC-SHA256 hex digest. `domain` separates uses so a CPF digest can never be
 * replayed as an activation-code or rate-limit digest.
 */
export function digest(value: string, hmacKey: string, domain: "cpf" | "activation_code" | "pin" | "rate_limit" | "counter_input" | "subject" | "mfa_recovery" | "counter_access_code" | "counter_device" | "account_deletion"): string {
  const key = Buffer.from(hmacKey, "base64");
  if (key.length !== 32) throw new Error("HMAC key must be 32 bytes");
  return createHmac("sha256", key).update(`${domain}\u0000${value}`, "utf8").digest("hex");
}
