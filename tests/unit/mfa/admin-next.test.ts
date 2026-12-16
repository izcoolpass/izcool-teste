import { describe, expect, it } from "vitest";
import { safeAdminNext, safeAppNext } from "@/modules/mfa/domain/admin-next";

describe("safeAdminNext", () => {
  it("keeps internal /admin paths, with their query", () => {
    expect(safeAdminNext("/admin")).toBe("/admin");
    expect(safeAdminNext("/admin/contas/abc")).toBe("/admin/contas/abc");
    expect(safeAdminNext("/admin/seguranca?periodo=7d")).toBe("/admin/seguranca?periodo=7d");
  });

  it("falls back to /admin for anything outside the admin area", () => {
    for (const bad of ["/instituicao", "/adminx", "/", "https://evil.example/admin", "//evil.example", "/\evil.example", "javascript:alert(1)", "admin", "", null, undefined]) {
      expect(safeAdminNext(bad)).toBe("/admin");
    }
  });

  it("never loops back to the verification pages", () => {
    expect(safeAdminNext("/admin/verificacao")).toBe("/admin");
    expect(safeAdminNext("/admin/verificacao/ativar?next=/admin")).toBe("/admin");
    expect(safeAdminNext("/admin/verificacao/recuperar")).toBe("/admin");
  });

  it("rejects dot segments and control characters", () => {
    expect(safeAdminNext("/admin/../instituicao")).toBe("/admin");
    expect(safeAdminNext("/admin/x\r\nSet-Cookie: a=b")).toBe("/admin");
  });
});

describe("safeAppNext (D154)", () => {
  it("keeps an internal path of any area, with its query", () => {
    expect(safeAppNext("/instituicao/membros?status=ativo", "/instituicao")).toBe("/instituicao/membros?status=ativo");
    expect(safeAppNext("/parceiro/conta", "/parceiro")).toBe("/parceiro/conta");
  });

  it("falls back to home for the verification pages, the admin area, traversal and anything external", () => {
    for (const bad of ["/verificacao", "/verificacao/ativar?next=/instituicao", "/admin", "/admin/contas", "/instituicao/../admin", "https://evil.example/instituicao", "//evil.example", "", null, undefined]) {
      expect(safeAppNext(bad, "/instituicao")).toBe("/instituicao");
    }
  });

  it("does not mistake a longer name for the verification pages", () => {
    expect(safeAppNext("/verificacaox", "/rede")).toBe("/verificacaox");
  });
});
