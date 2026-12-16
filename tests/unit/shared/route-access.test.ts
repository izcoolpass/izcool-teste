import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_BY_AREA } from "@/shared/config/navigation";
import { APP_PATHS_ON_MARKETING } from "@/shared/config/hosts";
import { ROUTE_ACCESS } from "@/shared/config/routes";
import { AREAS, AREA_HOME, findRouteRule } from "@/shared/domain/access";

const APP_DIR = join(process.cwd(), "src", "app");

/** Every URL the filesystem serves (pages + route handlers), with groups and privates stripped. */
function servedRoutes(dir = APP_DIR): string[] {
  const routes: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (!entry.startsWith("_")) routes.push(...servedRoutes(full));
    } else if (/^(page|route)\.tsx?$/.test(entry) || /^(robots|sitemap|manifest)\.ts$/.test(entry)) {
      const segments = relative(APP_DIR, dir).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
      const base = `/${segments.join("/")}`;
      routes.push(entry.startsWith("robots") ? "/robots.txt" : entry.startsWith("manifest") ? "/manifest.webmanifest" : entry.startsWith("sitemap") ? "/sitemap.xml" : base);
    }
  }
  return routes;
}

/** Public prefixes served by `rewrites()` in next.config.ts: no file under src/app backs them. */
const REWRITTEN_PREFIXES = ["/monitoring", "/ingest"];

describe("route-access map (fail closed)", () => {
  it("covers every served route with an explicit rule", () => {
    const unmapped = servedRoutes().filter((path) => !findRouteRule(ROUTE_ACCESS, path));
    expect(unmapped).toEqual([]);
  });

  it("never lets a rule name a prefix that nothing serves (stale entries hide mistakes)", () => {
    const served = [...servedRoutes(), ...REWRITTEN_PREFIXES];
    const stale = ROUTE_ACCESS.filter((r) => !served.some((p) => p === r.prefix || p.startsWith(`${r.prefix}/`)));
    expect(stale.map((r) => r.prefix)).toEqual([]);
  });

  it("matches on segment boundaries and prefers the longest prefix", () => {
    expect(findRouteRule(ROUTE_ACCESS, "/escolas")).toBeNull();
    expect(findRouteRule(ROUTE_ACCESS, "/convite/pendente")?.access.kind).toBe("public");
    expect(findRouteRule(ROUTE_ACCESS, "/convite")?.access.kind).toBe("session");
    expect(findRouteRule(ROUTE_ACCESS, "/ativar/concluir")?.access.kind).toBe("session");
    expect(findRouteRule(ROUTE_ACCESS, "/instituicao/membros")?.access).toEqual({ kind: "area", areas: ["escola"] });
    // D100: erasure is the platform's (super admin area); the retention job is Bearer-checked in the handler.
    expect(findRouteRule(ROUTE_ACCESS, "/admin/seguranca/retencao")?.access).toEqual({ kind: "area", areas: ["admin"] });
    expect(findRouteRule(ROUTE_ACCESS, "/api/cron/retention")?.access.kind).toBe("public");
  });

  it("keeps health, the Sentry tunnel and the PostHog proxy public", () => {
    for (const path of ["/api/health", "/api/site-assets/og-x.jpg", "/api/brand-icon/app/32", "/favicon.ico", "/monitoring", "/monitoring/envelope", "/ingest/e", "/ingest/static/array.js"]) {
      expect(findRouteRule(ROUTE_ACCESS, path)?.access.kind, path).toBe("public");
    }
  });

  it("D124: every app page is either sent to the app address from the marketing address, or deliberately not", () => {
    // Served by the marketing address itself (site pages, files, health), shared infrastructure, or 404 there on purpose (D139: the counter link opens only on the app address).
    const handledElsewhere = ["/", "/site", "/api", "/admin", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/manutencao", "/design-system", "/sentry-tunnel", "/favicon.ico", "/balcao"];
    const top = new Set(servedRoutes().map((p) => `/${p.split("/")[1] ?? ""}`).filter((p) => p !== "/" || false));
    const missing = [...top].filter((p) => !handledElsewhere.includes(p) && !APP_PATHS_ON_MARKETING.includes(p as (typeof APP_PATHS_ON_MARKETING)[number]));
    expect(missing).toEqual([]);
  });

  it("maps every area home and nav entry to that area", () => {
    for (const area of AREAS) {
      expect(findRouteRule(ROUTE_ACCESS, AREA_HOME[area])?.access).toEqual({ kind: "area", areas: [area] });
      for (const item of NAV_BY_AREA[area].flatMap((g) => g.items)) {
        const rule = findRouteRule(ROUTE_ACCESS, item.href);
        expect(rule?.access.kind === "area" && rule.access.areas.includes(area), item.href).toBe(true);
      }
    }
  });
});
