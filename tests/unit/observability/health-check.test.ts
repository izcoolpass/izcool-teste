import { describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "@/shared/config/version";
import { checkHealth, shortCommit } from "@/shared/infrastructure/health/health-check";

const base = { timeoutMs: 50, env: "test" };

describe("shortCommit", () => {
  it("keeps 7 characters, or says local", () => {
    expect(shortCommit("0123456789abcdef")).toBe("0123456");
    expect(shortCommit(undefined)).toBe("local");
    expect(shortCommit("  ")).toBe("local");
  });
});

describe("checkHealth", () => {
  it("answers ok with the short commit and the environment", async () => {
    const result = await checkHealth({ ...base, ping: async () => [{ "?column?": 1 }], commit: "abcdef0123456" });
    expect(result).toEqual({ success: true, data: { status: "ok", version: APP_VERSION, commit: "abcdef0", env: "test" } });
  });

  it("answers UNAVAILABLE and reports the cause when the database throws", async () => {
    const onFailure = vi.fn();
    const result = await checkHealth({
      ...base,
      ping: async () => {
        throw new Error("connection refused");
      },
      commit: undefined,
      onFailure,
    });
    expect(result).toMatchObject({ success: false, error: { code: "UNAVAILABLE" } });
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it("answers UNAVAILABLE when the database hangs past the timeout", async () => {
    const result = await checkHealth({ ...base, ping: () => new Promise(() => undefined), commit: undefined });
    expect(result).toMatchObject({ success: false, error: { code: "UNAVAILABLE" } });
  });
});
