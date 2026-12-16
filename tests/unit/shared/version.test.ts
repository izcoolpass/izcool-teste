import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "@/shared/config/version";

describe("release number (D172)", () => {
  it("is year.month.release, and the changelog opens with it", () => {
    expect(APP_VERSION).toMatch(/^20\d{2}\.([1-9]|1[0-2])\.[1-9]\d*$/);
    expect(/^## (\S+)/m.exec(readFileSync("CHANGELOG.md", "utf8"))?.[1]).toBe(APP_VERSION);
  });
});
