import { describe, expect, it } from "vitest";
import { safeAdminNext } from "@/modules/mfa/domain/admin-next";

describe("safeAdminNext", () => {
  it("keeps internal /admin paths, with their query", () => {
    expect(safeAdminNext("/admin")).toBe("/admin");
    expect(safeAdminNext("/admin/contas/abc")).toBe("/admin/contas/abc");
    expect(safeAdminNext("/admin/seguranca?periodo=7d")).toBe("/admin/seguranca?periodo=7d");
  });

  it("falls back to /admin for anything outside the admin area", () => {
    for (const bad of ["/escola", "/adminx", "/", "https://evil.example/admin", "//evil.example", "/\evil.example", "javascript:alert(1)", "admin", "", null, undefined]) {
      expect(safeAdminNext(bad)).toBe("/admin");
    }
  });

  it("never loops back to the verification pages", () => {
    expect(safeAdminNext("/admin/verificacao")).toBe("/admin");
    expect(safeAdminNext("/admin/verificacao/ativar?next=/admin")).toBe("/admin");
    expect(safeAdminNext("/admin/verificacao/recuperar")).toBe("/admin");
  });

  it("rejects dot segments and control characters", () => {
    expect(safeAdminNext("/admin/../escola")).toBe("/admin");
    expect(safeAdminNext("/admin/x\r\nSet-Cookie: a=b")).toBe("/admin");
  });
});
