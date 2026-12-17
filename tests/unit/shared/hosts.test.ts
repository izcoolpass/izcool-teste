import { describe, expect, it } from "vitest";
import { adminMfaRequired, APP_PATHS_ON_MARKETING, classifyHost, demoDecision, hostDecision, isImpersonationViewPath, MARKETING_PATHS, normalizeHost, type HostConfig } from "@/shared/config/hosts";

const config: HostConfig = { appUrl: "https://app.izcool.com.br", adminUrl: "https://admin.izcool.com.br", appEnv: "production" };

describe("classifyHost (D119)", () => {
  it("matches the exact hostname, ignoring case and port", () => {
    expect(classifyHost("admin.izcool.com.br", config)).toBe("admin");
    expect(classifyHost("ADMIN.Izcool.com.br", config)).toBe("admin");
    expect(classifyHost("admin.izcool.com.br:443", config)).toBe("admin");
    expect(classifyHost("app.izcool.com.br", config)).toBe("app");
    expect(classifyHost("APP.izcool.com.br:3000", config)).toBe("app");
  });

  it("never treats look-alike hosts as admin or app", () => {
    for (const host of ["admin.izcool.com.br.evil.com", "xadmin.izcool.com.br", "evil.com/admin.izcool.com.br", "izcool.com.br", "admin.izcool.com.br@evil.com", "", null, undefined]) {
      expect(classifyHost(host, config), String(host)).toBe("other");
    }
  });

  it("is single mode without an admin URL", () => {
    expect(classifyHost("app.izcool.com.br", { ...config, adminUrl: undefined })).toBe("single");
    expect(classifyHost("anything.test", { ...config, adminUrl: undefined })).toBe("single");
  });

  it("normalizes hosts", () => {
    expect(normalizeHost("Foo.Test:8080")).toBe("foo.test");
    expect(normalizeHost("")).toBeNull();
  });
});

describe("hostDecision (D119)", () => {
  const ADMIN = config.adminUrl;
  const decide = (kind: Parameters<typeof hostDecision>[0], path: string, env: HostConfig["appEnv"] = "production", search = "") => hostDecision(kind, path, env, ADMIN, search);

  it("single mode never intervenes", () => {
    expect(hostDecision("single", "/admin", "production")).toEqual({ action: "next" });
    expect(hostDecision("single", "/instituicao", "production")).toEqual({ action: "next" });
  });

  it("admin host serves /admin/** and the session pages", () => {
    for (const path of ["/admin", "/admin/", "/admin/contas/1", "/login", "/auth/confirm", "/esqueci-senha", "/redefinir-senha", "/conta", "/conta/senha", "/escolher-perfil", "/convites", "/link-expirado", "/muitas-tentativas", "/acesso-negado", "/manutencao", "/api/health", "/monitoring/envelope", "/ingest/e", "/sentry-tunnel"]) {
      expect(decide("admin", path), path).toEqual({ action: "next" });
    }
  });

  it("admin host sends the root to /admin and 404s everything else", () => {
    expect(decide("admin", "/")).toEqual({ action: "redirect", to: "/admin" });
    for (const path of ["/instituicao", "/rede/x", "/carteirinha", "/administrador", "/adminx", "/loginx", "/ativar", "/termos", "/api/cron/purge", "/api/fotos/1", "/contas"]) {
      expect(decide("admin", path), path).toEqual({ action: "notFound" });
    }
  });

  it("D157: with the support-mode cookie the admin host also opens the person's area and image routes, and nothing else", () => {
    const withCookie = (path: string) => hostDecision("admin", path, "production", ADMIN, "", undefined, undefined, true);
    for (const path of ["/instituicao", "/instituicao/membros/1", "/rede", "/parceiro/ofertas", "/carteirinha", "/api/fotos/1", "/api/logos/1", "/api/parceiros/1", "/api/brand-icon"]) {
      expect(withCookie(path), path).toEqual({ action: "next" });
    }
    for (const path of ["/escolax", "/ativar", "/api/cron/purge", "/termos", "/contas"]) expect(withCookie(path), path).toEqual({ action: "notFound" });
    expect(isImpersonationViewPath("/instituicao/x")).toBe(true);
    expect(isImpersonationViewPath("/admin/contas")).toBe(false);
  });

  it("app host redirects /admin/** to the admin host keeping path and query", () => {
    expect(decide("app", "/admin")).toEqual({ action: "redirect", to: "https://admin.izcool.com.br/admin" });
    expect(decide("app", "/admin/", "production", "?a=1&b=2")).toEqual({ action: "redirect", to: "https://admin.izcool.com.br/admin/?a=1&b=2" });
    expect(decide("app", "/admin/seguranca/9", "test", "?code=x")).toEqual({ action: "redirect", to: "https://admin.izcool.com.br/admin/seguranca/9?code=x" });
  });

  it("app host leaves everything else alone, including look-alike paths", () => {
    for (const path of ["/", "/login", "/instituicao", "/administrador", "/adminx"]) expect(decide("app", path), path).toEqual({ action: "next" });
  });

  it("redirects to the origin of an admin URL that has a trailing slash or path", () => {
    expect(hostDecision("app", "/admin", "test", "https://admin.izcool.com.br/", "")).toEqual({ action: "redirect", to: "https://admin.izcool.com.br/admin" });
  });

  it("other hosts (previews) open everything outside production", () => {
    for (const env of ["local", "test"] as const) {
      expect(decide("other", "/admin", env)).toEqual({ action: "next" });
      expect(decide("other", "/instituicao", env)).toEqual({ action: "next" });
    }
  });

  it("other hosts in production behave as app without admin, and never redirect to the real admin", () => {
    expect(decide("other", "/admin")).toEqual({ action: "notFound" });
    expect(decide("other", "/admin/contas", "production", "?x=1")).toEqual({ action: "notFound" });
    expect(decide("other", "/instituicao")).toEqual({ action: "next" });
    expect(decide("other", "/")).toEqual({ action: "next" });
  });
});

describe("adminMfaRequired (D120)", () => {
  it("is required in production, on any address", () => {
    for (const hostKind of ["app", "admin", "other", "single"] as const) expect(adminMfaRequired({ appEnv: "production", hostKind })).toBe(true);
  });

  it("is required on the admin address of the test environment", () => {
    expect(adminMfaRequired({ appEnv: "test", hostKind: "admin" })).toBe(true);
    expect(adminMfaRequired({ appEnv: "local", hostKind: "admin" })).toBe(true);
  });

  it("is not required on test previews, test single mode or local", () => {
    expect(adminMfaRequired({ appEnv: "test", hostKind: "other" })).toBe(false);
    expect(adminMfaRequired({ appEnv: "test", hostKind: "single" })).toBe(false);
    expect(adminMfaRequired({ appEnv: "test", hostKind: "app" })).toBe(false);
    expect(adminMfaRequired({ appEnv: "local", hostKind: "single" })).toBe(false);
  });
});

describe("demoDecision (D121)", () => {
  it("answers 404 for /admin and below only in demo mode", () => {
    for (const path of ["/admin", "/admin/", "/admin/instituicoes", "/admin/a/b"]) {
      expect(demoDecision(true, path), path).toEqual({ action: "notFound" });
      expect(demoDecision(false, path), path).toBeNull();
    }
  });

  it("has no opinion about other paths", () => {
    for (const path of ["/", "/login", "/administrador", "/instituicao/admin"]) expect(demoDecision(true, path), path).toBeNull();
  });
});

describe("marketing address (D124)", () => {
  const withSite: HostConfig = { ...config, marketingUrl: "https://izcool.com.br" };
  const APP = config.appUrl;
  const SITE = "https://izcool.com.br";
  const decide = (kind: Parameters<typeof hostDecision>[0], path: string, env: HostConfig["appEnv"] = "production", search = "", marketingUrl: string | null = SITE) =>
    hostDecision(kind, path, env, config.adminUrl, search, marketingUrl ?? undefined, APP);

  it("classifies the bare name and www, exact match only", () => {
    expect(classifyHost("izcool.com.br", withSite)).toBe("marketing");
    expect(classifyHost("WWW.izcool.com.br:443", withSite)).toBe("marketing");
    expect(classifyHost("app.izcool.com.br", withSite)).toBe("app");
    expect(classifyHost("admin.izcool.com.br", withSite)).toBe("admin");
    for (const host of ["izcool.com.br.evil.com", "xizcool.com.br", "www.izcool.com.br.evil.com", "sub.izcool.com.br", "", null]) {
      expect(classifyHost(host, withSite), String(host)).not.toBe("marketing");
    }
  });

  it("treats a www marketing URL as the same site as the bare name", () => {
    expect(classifyHost("izcool.com.br", { ...withSite, marketingUrl: "https://www.izcool.com.br" })).toBe("marketing");
  });

  it("without MARKETING_SITE_URL nothing is classified as marketing (safe deploy)", () => {
    expect(classifyHost("izcool.com.br", config)).toBe("other");
    expect(classifyHost("izcool.com.br", { ...config, adminUrl: undefined })).toBe("single");
  });

  it("marketing address serves the pages from /site, keeping the clean URL", () => {
    expect(decide("marketing", "/")).toEqual({ action: "rewrite", to: "/site" });
    for (const path of MARKETING_PATHS.filter((p) => p !== "/")) {
      expect(decide("marketing", path), path).toEqual({ action: "rewrite", to: `/site${path}` });
      expect(decide("marketing", `${path}/`), path).toEqual({ action: "rewrite", to: `/site${path}` });
    }
  });

  it("marketing address sends app pages to the app address, keeping path and query", () => {
    expect(decide("marketing", "/login")).toEqual({ action: "redirect", to: "https://app.izcool.com.br/login" });
    expect(decide("marketing", "/ativar", "production", "?a=1")).toEqual({ action: "redirect", to: "https://app.izcool.com.br/ativar?a=1" });
    expect(decide("marketing", "/instituicao/membros")).toEqual({ action: "redirect", to: "https://app.izcool.com.br/instituicao/membros" });
    for (const path of APP_PATHS_ON_MARKETING) expect(decide("marketing", path), path).toMatchObject({ action: "redirect" });
  });

  it("marketing address never serves the admin or the app APIs, and 404s the rest with the site's own page", () => {
    for (const path of ["/admin", "/admin/contas", "/api/fotos/1", "/api/cron/purge"]) expect(decide("marketing", path), path).toEqual({ action: "notFound" });
    expect(decide("marketing", "/nao-existe")).toEqual({ action: "rewrite", to: "/site/nao-existe" });
    // Look-alikes of app paths are not app paths.
    expect(decide("marketing", "/loginx")).toEqual({ action: "rewrite", to: "/site/loginx" });
    expect(decide("marketing", "/escolas/x")).toEqual({ action: "rewrite", to: "/site/escolas/x" });
  });

  it("marketing address leaves files, health and robots alone", () => {
    for (const path of ["/brand/zeca.svg", "/icons/favicon-32.png", "/api/health", "/robots.txt", "/sitemap.xml", "/manutencao"]) expect(decide("marketing", path), path).toEqual({ action: "next" });
  });

  it("/site/** on the marketing address redirects to the clean address", () => {
    expect(decide("marketing", "/site")).toEqual({ action: "redirect", to: "/" });
    expect(decide("marketing", "/site/escolas", "production", "?x=1")).toEqual({ action: "redirect", to: "/escolas?x=1" });
  });

  it("/site/** on the app or admin address: redirect to the site when it exists, 404 in production without it, open elsewhere", () => {
    expect(decide("app", "/site/lojas", "production", "?x=1")).toEqual({ action: "redirect", to: "https://izcool.com.br/lojas?x=1" });
    expect(decide("app", "/site")).toEqual({ action: "redirect", to: "https://izcool.com.br/" });
    expect(decide("single", "/site/lojas")).toEqual({ action: "redirect", to: "https://izcool.com.br/lojas" });
    expect(decide("app", "/site/lojas", "production", "", null)).toEqual({ action: "notFound" });
    expect(decide("single", "/site/lojas", "production", "", null)).toEqual({ action: "notFound" });
    expect(decide("app", "/site/lojas", "test", "", null)).toEqual({ action: "next" });
    expect(decide("single", "/site", "local", "", null)).toEqual({ action: "next" });
    expect(decide("other", "/site/lojas", "test", "", null)).toEqual({ action: "next" });
    expect(decide("admin", "/site/lojas")).toEqual({ action: "notFound" });
  });

  it("the app address keeps everything as before, marketing paths included (they are not app routes)", () => {
    for (const path of ["/", "/login", "/instituicao", "/alunos", "/contato"]) expect(decide("app", path), path).toEqual({ action: "next" });
    expect(decide("app", "/admin")).toEqual({ action: "redirect", to: "https://admin.izcool.com.br/admin" });
  });

  it("does not change any decision when no marketing address is set", () => {
    for (const kind of ["app", "other", "single"] as const) {
      for (const path of ["/", "/login", "/instituicao", "/alunos"]) expect(decide(kind, path, "production", "", null), `${kind} ${path}`).toEqual({ action: "next" });
    }
  });
});

describe("the counter link /balcao/<code> (D139)", () => {
  const path = "/balcao/k7m29qxa4b";

  it("opens on the app address (and in single mode), never on the admin address", () => {
    expect(hostDecision("app", path, "production", config.adminUrl)).toEqual({ action: "next" });
    expect(hostDecision("single", path, "production")).toEqual({ action: "next" });
    expect(hostDecision("admin", path, "production", config.adminUrl)).toEqual({ action: "notFound" });
  });

  it("is not a marketing page: the marketing address answers its own 404, with no redirect to the app", () => {
    const decision = hostDecision("marketing", path, "production", config.adminUrl, "", "https://izcool.com.br", config.appUrl);
    expect(decision).toEqual({ action: "rewrite", to: `/site${path}` });
  });

  it("the demo does not touch it", () => {
    expect(demoDecision(true, path)).toBeNull();
  });
});
