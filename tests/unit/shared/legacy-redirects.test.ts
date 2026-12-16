import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_REDIRECTS } from "@/shared/config/legacy-redirects";
import { ROUTE_ACCESS } from "@/shared/config/routes";
import { findRouteRule } from "@/shared/domain/access";

/** The first rule that matches wins; only the `:path*` tail is used here. Like Vercel, an empty tail leaves the slash before it. */
function follow(path: string): string {
  for (const { source, destination } of LEGACY_REDIRECTS) {
    const base = source.replace("/:path*", "");
    if (path === source || (source !== base && (path === base || path.startsWith(`${base}/`)))) return destination.replace(":path*", path.slice(base.length + 1));
  }
  return path;
}

describe("legacy redirects (D171)", () => {
  it.each([
    ["/escola", "/instituicao"],
    ["/escola/alunos", "/instituicao/membros?tipo=student"],
    ["/escola/alunos/novo", "/instituicao/membros/novo?tipo=student"],
    ["/escola/alunos/importar/modelo", "/instituicao/membros/importar/modelo?tipo=student"],
    ["/escola/alunos/abc", "/instituicao/membros/abc"],
    ["/escola/alunos/abc/editar", "/instituicao/membros/abc/editar"],
    ["/escola/funcionarios", "/instituicao/membros?tipo=employee"],
    ["/escola/funcionarios/importar", "/instituicao/membros/importar?tipo=employee"],
    ["/escola/funcionarios/abc", "/instituicao/membros/abc"],
    ["/escola/moderacao", "/instituicao/fotos"],
    ["/escola/config", "/instituicao/configuracoes"],
    ["/escola/dependentes/abc", "/instituicao/dependentes/abc"],
    ["/escola/estatisticas/relatorio", "/instituicao/estatisticas/relatorio"],
    ["/admin/escolas", "/admin/instituicoes"],
    ["/admin/planos", "/admin/financeiro/planos"],
    ["/admin/documentos", "/admin/seguranca/documentos"],
    ["/admin/escolas/abc/membros/def/editar", "/admin/instituicoes/abc/membros/def/editar"],
    ["/admin/planos/novo", "/admin/financeiro/planos/novo"],
    ["/admin/documentos/termos/3", "/admin/seguranca/documentos/termos/3"],
    ["/admin/marca", "/admin/site?aba=icones"],
    ["/parceiro/escolas", "/parceiro/instituicoes"],
    ["/api/lojas/abc/logo.webp", "/api/parceiros/abc/logo.webp"],
  ])("%s goes to %s", (from, to) => expect(follow(from)).toBe(to));

  it("leaves the marketing pages alone, and never needs a second step", () => {
    expect(follow("/escolas")).toBe("/escolas");
    for (const { destination } of LEGACY_REDIRECTS) {
      const path = destination.split("?")[0]!.replace("/:path*", "");
      expect(follow(path), path).toBe(path);
      expect(findRouteRule(ROUTE_ACCESS, path), path).not.toBeNull();
    }
  });

  it("no page is still served at an old address", () => {
    for (const { source } of LEGACY_REDIRECTS) {
      const path = source.replace("/:path*", "");
      for (const root of ["src/app", "src/app/(areas)", "src/app/(areas)/parceiro/(painel)"]) expect(existsSync(join(process.cwd(), root, path)), `${root}${path}`).toBe(false);
    }
  });

  it("stays temporary until production is stable on the new map (BACKLOG)", () => {
    expect(LEGACY_REDIRECTS.every((r) => r.permanent === false)).toBe(true);
  });
});
