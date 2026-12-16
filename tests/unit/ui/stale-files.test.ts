import { describe, expect, it } from "vitest";
import { isMissingFile, mayReload } from "@/shared/ui/stale-files";

describe("reload when a file of the page is missing", () => {
  it("reacts only to a script that did not load", () => {
    expect(isMissingFile(Object.assign(new Error("Loading chunk 1198 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isMissingFile(new Error("other"))).toBe(false);
  });

  it("reloads at most once a minute", () => {
    expect(mayReload(null, 1_000_000)).toBe(true);
    expect(mayReload("1000000", 1_059_999)).toBe(false);
    expect(mayReload("1000000", 1_060_000)).toBe(true);
    expect(mayReload("garbage", 1_000_000)).toBe(true);
  });
});
