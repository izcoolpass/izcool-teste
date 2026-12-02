import { describe, expect, it } from "vitest";
import { readImpersonationCookie, signImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";
import { signValue } from "@/shared/infrastructure/crypto/signed-value";

const RING = { k1: Buffer.alloc(32, 7).toString("base64") };
const value = { id: "11111111-1111-4111-8111-111111111111", adminAccountId: "22222222-2222-4222-8222-222222222222" };

describe("impersonation cookie (D157)", () => {
  it("round-trips a signed value", () => {
    expect(readImpersonationCookie(signImpersonationCookie(value, RING, "k1"), RING)).toEqual(value);
  });

  it("rejects missing, tampered, wrong-purpose and malformed values", () => {
    const token = signImpersonationCookie(value, RING, "k1");
    expect(readImpersonationCookie(undefined, RING)).toBeNull();
    expect(readImpersonationCookie(`${token}x`, RING)).toBeNull();
    expect(readImpersonationCookie(signValue(`${value.id}|${value.adminAccountId}`, "profile", RING, "k1"), RING)).toBeNull();
    expect(readImpersonationCookie(signValue("not-a-uuid|also-not", "impersonation", RING, "k1"), RING)).toBeNull();
  });
});
