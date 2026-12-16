import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/shared/infrastructure/crypto/timing-safe";
import { decideMaintenance } from "@/shared/infrastructure/http/maintenance";

const token = "t".repeat(30);
const input = (path: string, cookie?: string) => ({
  enabled: true,
  retryAfterSeconds: 600,
  bypassToken: token,
  url: new URL(`https://app.test${path}`),
  bypassCookie: cookie,
});

describe("decideMaintenance", () => {
  it("passes everything when disabled", () => {
    expect(decideMaintenance({ ...input("/instituicao"), enabled: false })).toEqual({ kind: "pass" });
  });

  it("blocks with Retry-After when enabled", () => {
    expect(decideMaintenance(input("/instituicao"))).toEqual({ kind: "block", retryAfterSeconds: 600 });
  });

  it("never blocks the maintenance page itself", () => {
    expect(decideMaintenance(input("/manutencao")).kind).toBe("pass");
  });

  it("exchanges a valid token for a hashed cookie and strips it from the URL", () => {
    const decision = decideMaintenance(input(`/instituicao?manutencao=${token}&q=1`));
    expect(decision.kind).toBe("grant-bypass");
    if (decision.kind !== "grant-bypass") return;
    expect(decision.cookieValue).toBe(sha256Hex(token));
    expect(decision.cleanUrl.search).toBe("?q=1");
  });

  it("rejects a wrong token", () => {
    expect(decideMaintenance(input("/instituicao?manutencao=wrong")).kind).toBe("block");
  });

  it("passes with a valid bypass cookie", () => {
    expect(decideMaintenance(input("/instituicao", sha256Hex(token))).kind).toBe("pass");
  });
});
