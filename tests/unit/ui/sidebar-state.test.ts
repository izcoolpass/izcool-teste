import { describe, expect, it } from "vitest";
import { isSidebarCollapsed, SIDEBAR_COOKIE, sidebarCookie } from "@/shared/ui/shell/sidebar-state";

describe("sidebar cookie", () => {
  it("reads only the collapsed value as collapsed", () => {
    expect(isSidebarCollapsed("collapsed")).toBe(true);
    expect(isSidebarCollapsed("expanded")).toBe(false);
    expect(isSidebarCollapsed(undefined)).toBe(false);
    expect(isSidebarCollapsed("anything")).toBe(false);
  });
  it("writes a value the reader understands, for the whole site, for a year", () => {
    for (const collapsed of [true, false]) {
      const cookie = sidebarCookie(collapsed);
      const [pair] = cookie.split("; ");
      const [name, value] = pair!.split("=");
      expect(name).toBe(SIDEBAR_COOKIE);
      expect(isSidebarCollapsed(value)).toBe(collapsed);
      expect(cookie).toContain("Path=/");
      expect(cookie).toContain("Max-Age=31536000");
    }
  });
});
