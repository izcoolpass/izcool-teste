import { describe, expect, it } from "vitest";
import { parseBirthDate } from "@/shared/domain/date";
import { signValue, verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { clientIp } from "@/shared/infrastructure/http/client-ip";
import { scrub, scrubDeep } from "@/shared/infrastructure/logger/scrub";
import { SESSION_MAX_AGE_SECONDS, hardenAuthCookie } from "@/shared/infrastructure/supabase/cookie-policy";
import { hasAuthCookie } from "@/shared/infrastructure/supabase/proxy-session";
import { safeReturnPath, withoutQuery } from "@/shared/kernel/return-path";
import { masks } from "@/shared/ui/masks";

const ring = { k1: Buffer.alloc(32, 7).toString("base64"), k2: Buffer.alloc(32, 9).toString("base64") };

describe("auth cookie policy (V02)", () => {
  it("forces HttpOnly, Lax and a 30-day ceiling over the library's 400-day default", () => {
    const out = hardenAuthCookie({ httpOnly: false, maxAge: 400 * 86400, sameSite: "lax", path: "/" }, { sessionOnly: false, secure: true });
    expect(out).toEqual({ path: "/", httpOnly: true, secure: true, sameSite: "lax", maxAge: SESSION_MAX_AGE_SECONDS });
  });

  it("D119: never sets a cookie domain, so app and admin sessions stay separate", () => {
    for (const sessionOnly of [true, false]) {
      expect(hardenAuthCookie({ domain: ".izcool.com.br", maxAge: 60 }, { sessionOnly, secure: true })).not.toHaveProperty("domain");
      expect(hardenAuthCookie({ domain: ".izcool.com.br", maxAge: 0 }, { sessionOnly, secure: true })).not.toHaveProperty("domain");
    }
  });

  it("drops the expiry for session-only logins and keeps deletions as deletions", () => {
    expect(hardenAuthCookie({ maxAge: 400 * 86400 }, { sessionOnly: true, secure: true }).maxAge).toBeUndefined();
    expect(hardenAuthCookie({ maxAge: 0 }, { sessionOnly: false, secure: true }).maxAge).toBe(0);
  });

  it("recognizes Supabase auth cookies, chunked or not", () => {
    expect(hasAuthCookie(["sb-abc-auth-token"])).toBe(true);
    expect(hasAuthCookie(["sb-abc-auth-token.0", "other"])).toBe(true);
    expect(hasAuthCookie(["up_profile", "sb-abc-code-verifier"])).toBe(false);
  });
});

describe("signed cookie values", () => {
  it("round-trips and survives rotation while the old key stays in the ring", () => {
    const token = signValue("acc|r:1", "profile", ring, "k1");
    expect(verifyValue(token, "profile", ring)).toBe("acc|r:1");
    expect(verifyValue(token, "profile", { k1: ring.k1 })).toBe("acc|r:1");
  });

  it("rejects tampering, another purpose, unknown keys and junk", () => {
    const token = signValue("acc|r:1", "profile", ring, "k1");
    const [, kid, sig] = token.split(".");
    const forged = `${Buffer.from("acc|r:2").toString("base64url")}.${kid}.${sig}`;
    expect(verifyValue(forged, "profile", ring)).toBeNull();
    expect(verifyValue(token, "counter", ring)).toBeNull();
    expect(verifyValue(token, "profile", { k2: ring.k2 })).toBeNull();
    expect(verifyValue("a.b", "profile", ring)).toBeNull();
    expect(verifyValue(undefined, "profile", ring)).toBeNull();
  });

  it("fails closed for key ids that name Object.prototype members (OPS-8)", () => {
    const [payload, , sig] = signValue("acc|r:1", "profile", ring, "k1").split(".");
    for (const kid of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(verifyValue(`${payload}.${kid}.${sig}`, "profile", ring)).toBeNull();
      expect(() => signValue("x", "profile", ring, kid)).toThrow(/unknown key id/);
    }
  });
});

describe("request helpers", () => {
  const headers = (map: Record<string, string>) => new Headers(map);

  it("trusts only the configured platform header (V19)", () => {
    const h = headers({ "x-forwarded-for": "6.6.6.6", "x-vercel-forwarded-for": "203.0.113.9, 10.0.0.1" });
    expect(clientIp(h, "x-vercel-forwarded-for")).toBe("203.0.113.9");
    expect(clientIp(h, undefined)).toBeNull();
    expect(clientIp(headers({ "x-vercel-forwarded-for": "not-an-ip" }), "x-vercel-forwarded-for")).toBeNull();
  });

  it("keeps only the pathname for events (INPUT-2)", () => {
    expect(withoutQuery("/instituicao/membros?q=52998224725")).toBe("/instituicao/membros");
    expect(withoutQuery("/instituicao/membros#x")).toBe("/instituicao/membros");
    expect(withoutQuery("/instituicao")).toBe("/instituicao");
  });

  it("accepts only internal return paths", () => {
    expect(safeReturnPath("/instituicao/membros?p=2")).toBe("/instituicao/membros?p=2");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "escola", "/a\u0000b", null]) expect(safeReturnPath(bad)).toBeNull();
  });
});

// Built at runtime so secret scanners do not mistake this documentation-style sample for a real token.
const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "not-a-real-signature"].join(".");

describe("PII scrubber (V13)", () => {
  it("redacts CPFs, emails, phones and tokens", () => {
    const line = scrub(`cpf 529.982.247-25 / 52998224725 email maria@escola.com tel (11) 98765-4321 token=abc123 ${fakeJwt}`);
    expect(line).not.toMatch(/529|maria|98765|abc123|eyJ/);
    expect(scrubDeep({ nested: ["maria@escola.com"], n: 1 })).toEqual({ nested: ["[email]"], n: 1 });
  });
});

describe("dates and masks", () => {
  it("parses real birth dates only", () => {
    expect(parseBirthDate("05/05/2005", "2026-09-28")).toBe("2005-05-05");
    expect(parseBirthDate("2005-05-05", "2026-09-28")).toBe("2005-05-05");
    expect(parseBirthDate("31/02/2005", "2026-09-28")).toBeNull();
    expect(parseBirthDate("01/01/2030", "2026-09-28")).toBeNull();
    expect(parseBirthDate("01/01/1899", "2026-09-28")).toBeNull();
  });

  it("formats date and activation-code input progressively", () => {
    expect(masks.date("0505")).toBe("05/05");
    expect(masks.date("05052005")).toBe("05/05/2005");
    expect(masks.activationCode("abcd efgh9")).toBe("ABCD-EFGH");
  });
});
