import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ProxySession from "@/shared/infrastructure/supabase/proxy-session";

const env = { APP_ENV: "test", MAINTENANCE_MODE: "off", MAINTENANCE_RETRY_AFTER: 600, MAINTENANCE_BYPASS_TOKEN: undefined, CSP_REPORT_URI: undefined, NEXT_PUBLIC_SITE_URL: "https://app.test", ADMIN_SITE_URL: undefined as string | undefined, MARKETING_SITE_URL: undefined as string | undefined };
const refresh = vi.fn(async () => []);

vi.mock("@/shared/infrastructure/env", () => ({ serverEnv: () => env }));
vi.mock("@/shared/infrastructure/supabase/proxy-session", async (original) => ({
  ...(await original<typeof ProxySession>()),
  refreshAuthCookies: refresh,
}));

const { proxy, config } = await import("@/proxy");

const PREFETCH = { "next-router-prefetch": "1", purpose: "prefetch" };
function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`https://app.test${path}`, { headers: { cookie: "sb-abc-auth-token=x", ...headers } });
}

describe("proxy (M3)", () => {
  beforeEach(() => {
    env.MAINTENANCE_MODE = "off";
    env.ADMIN_SITE_URL = undefined;
    env.MARKETING_SITE_URL = undefined;
    env.APP_ENV = "test";
    refresh.mockClear();
  });

  it("has no matcher escape hatch based on request headers", () => {
    expect(JSON.stringify(config.matcher)).not.toContain("missing");
  });

  it("leaves the Sentry tunnel and the PostHog proxy out of the pipeline, but not look-alike paths", () => {
    const pattern = new RegExp(`^${config.matcher[0] as string}$`);
    for (const path of ["/monitoring", "/monitoring/envelope", "/ingest/e", "/ingest/static/array.js", "/brand/zeca.svg", "/brand/og-image.png"]) expect(pattern.test(path), path).toBe(false);
    for (const path of ["/monitoringx", "/ingestao", "/instituicao", "/api/health", "/", "/brandx", "/site"]) expect(pattern.test(path), path).toBe(true);
  });

  it("applies the security headers to prefetches, without the Auth refresh", async () => {
    const response = await proxy(request("/instituicao", PREFETCH));
    expect(response.headers.get("Content-Security-Policy")).toContain("'nonce-");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(refresh).not.toHaveBeenCalled();

    await proxy(request("/instituicao"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("never forwards a client-sent x-pathname or x-nonce", async () => {
    const response = await proxy(request("/instituicao", { ...PREFETCH, "x-pathname": "/forjado", "x-nonce": "forjado" }));
    expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/instituicao");
    expect(response.headers.get("x-middleware-request-x-nonce")).not.toBe("forjado");
  });

  it("keeps the maintenance gate for prefetches", async () => {
    env.MAINTENANCE_MODE = "on";
    const response = await proxy(request("/instituicao", PREFETCH));
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("600");
  });

  describe("host policy (D119)", () => {
    const hostRequest = (host: string, path: string, headers: Record<string, string> = {}) =>
      new NextRequest(`https://${host}${path}`, { headers: { host, cookie: "sb-abc-auth-token=x", ...headers } });

    beforeEach(() => {
      env.ADMIN_SITE_URL = "https://admin.test";
    });

    it("404s non-admin routes on the admin host and marks every response noindex", async () => {
      const blocked = await proxy(hostRequest("admin.test", "/instituicao"));
      expect(blocked.status).toBe(404);
      expect(blocked.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      const root = await proxy(hostRequest("admin.test", "/"));
      expect(root.status).toBe(307);
      expect(root.headers.get("location")).toBe("https://admin.test/admin");
      expect(root.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      const allowed = await proxy(hostRequest("admin.test", "/admin/contas"));
      expect(allowed.headers.get("Content-Security-Policy")).toContain("'nonce-");
      expect(allowed.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    });

    it("redirects /admin on the app host to the admin host, keeping the query", async () => {
      const response = await proxy(hostRequest("app.test", "/admin/seguranca?code=1"));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://admin.test/admin/seguranca?code=1");
    });

    it("ignores X-Forwarded-Host", async () => {
      const response = await proxy(hostRequest("app.test", "/instituicao", { "x-forwarded-host": "admin.test" }));
      expect(response.status).not.toBe(404);
    });

    it("opens everything on preview hosts outside production and hides the admin in production", async () => {
      expect((await proxy(hostRequest("preview.vercel.app", "/admin"))).headers.get("location")).toBeNull();
      env.APP_ENV = "production";
      expect((await proxy(hostRequest("preview.vercel.app", "/admin"))).status).toBe(404);
    });
  });

  describe("marketing address (D124)", () => {
    const siteRequest = (host: string, path: string) => new NextRequest(`https://${host}${path}`, { headers: { host } });

    beforeEach(() => {
      env.MARKETING_SITE_URL = "https://izcool.test";
      env.APP_ENV = "production";
    });

    it("serves a page by rewriting to /site, signed out, indexable, with the site surface and a CSP", async () => {
      const response = await proxy(siteRequest("izcool.test", "/escolas"));
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-rewrite")).toBe("https://izcool.test/site/escolas");
      expect(response.headers.get("x-middleware-request-x-surface")).toBe("site");
      expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/escolas");
      expect(response.headers.get("Content-Security-Policy")).toContain("'nonce-");
      expect(response.headers.get("X-Robots-Tag")).toBeNull();
      expect(response.headers.get("Cache-Control")).toBeNull();
    });

    it("answers www the same way and sends app pages to the app address", async () => {
      expect((await proxy(siteRequest("www.izcool.test", "/"))).headers.get("x-middleware-rewrite")).toBe("https://www.izcool.test/site");
      const login = await proxy(siteRequest("izcool.test", "/login?next=%2Finstituicao"));
      expect(login.status).toBe(307);
      expect(login.headers.get("location")).toBe("https://app.test/login?next=%2Finstituicao");
    });

    it("a client-sent x-surface never reaches the app", async () => {
      const forged = await proxy(new NextRequest("https://app.test/instituicao", { headers: { cookie: "sb-abc-auth-token=x", "x-surface": "site" } }));
      expect(forged.headers.get("x-middleware-request-x-surface")).toBeNull();
    });

    it("keeps the maintenance gate on the marketing address", async () => {
      env.MAINTENANCE_MODE = "on";
      const response = await proxy(siteRequest("izcool.test", "/"));
      expect(response.status).toBe(503);
    });

    it("sends /site on the app address to the marketing address", async () => {
      const response = await proxy(new NextRequest("https://app.test/site/contato", { headers: { host: "app.test" } }));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://izcool.test/contato");
    });
  });
});
