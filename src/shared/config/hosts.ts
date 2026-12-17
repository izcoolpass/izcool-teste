/**
 * D119 + D124: which address the request came in on decides what opens. Pure (no process access) so it is
 * unit-tested. Without `adminUrl` the system runs in single mode and nothing here changes behavior.
 */

export type HostKind = "app" | "admin" | "marketing" | "other" | "single";
export type AppEnv = "local" | "test" | "production";

export type HostDecision = { action: "next" } | { action: "redirect"; to: string } | { action: "rewrite"; to: string } | { action: "notFound" };

export interface HostConfig {
  appUrl: string;
  adminUrl?: string | undefined;
  /** D124: the marketing site address (`https://izcool.com.br`); `www.` of the same name is the same site. */
  marketingUrl?: string | undefined;
  appEnv: AppEnv;
}

/** Pages the admin address serves besides /admin/**: sign-in and session support, health, the public icon and site-image routes (D130, D131) and third-party pass-throughs. */
const ADMIN_HOST_PATHS = [
  "/admin",
  "/login",
  "/auth/confirm",
  "/esqueci-senha",
  "/redefinir-senha",
  "/conta",
  "/escolher-perfil",
  "/convites",
  "/link-expirado",
  "/muitas-tentativas",
  "/acesso-negado",
  "/manutencao",
  "/api/health",
  "/api/brand-icon",
  "/api/site-assets",
  "/monitoring",
  "/ingest",
  "/sentry-tunnel",
] as const;

/** D157: the area pages and image routes a support-mode window shows on the admin address (only with a valid `up_imp` cookie). */
const IMPERSONATION_VIEW_PATHS = ["/instituicao", "/rede", "/parceiro", "/carteirinha", "/api/fotos", "/api/logos", "/api/parceiros", "/api/brand-icon"] as const;

/** Lowercase hostname without port; null when the value is not a usable host. */
export function normalizeHost(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const hostname = new URL(`http://${value.trim()}`).hostname.toLowerCase();
    return hostname === "" ? null : hostname;
  } catch {
    return null;
  }
}

function hostOfUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Exact hostname match only: `admin.izcool.com.br.evil.com` is never the admin address. */
export function classifyHost(host: string | null | undefined, { appUrl, adminUrl, marketingUrl }: HostConfig): HostKind {
  const current = normalizeHost(host);
  const marketingHost = hostOfUrl(marketingUrl)?.replace(/^www\./, "");
  if (marketingHost && current !== null && (current === marketingHost || current === `www.${marketingHost}`)) return "marketing";
  const adminHost = hostOfUrl(adminUrl);
  if (!adminHost) return "single";
  if (current === null) return "other";
  if (current === adminHost) return "admin";
  if (current === hostOfUrl(appUrl)) return "app";
  return "other";
}

function trimTrailingSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** D157: paths that render as the person being viewed in support mode: read only, no Server Action, no write. */
export function isImpersonationViewPath(pathname: string): boolean {
  const path = trimTrailingSlash(pathname);
  return IMPERSONATION_VIEW_PATHS.some((prefix) => isUnder(path, prefix));
}

export function isAdminPath(pathname: string): boolean {
  return isUnder(trimTrailingSlash(pathname), "/admin");
}

/** D124: the marketing pages, as the visitor types them on the marketing address. Served from `/site/**` internally. */
export const MARKETING_PATHS = ["/", "/alunos", "/escolas", "/lojas", "/seguranca", "/contato"] as const;

/** D124: what the marketing address serves as it is (files, health, observability pass-throughs). Everything else is an app page or a 404. */
const MARKETING_PASSTHROUGH = ["/brand", "/icons", "/api/health", "/api/brand-icon", "/api/site-assets", "/favicon.ico", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/manutencao", "/monitoring", "/ingest", "/sentry-tunnel"] as const;

/** D124: app pages a visitor may reach by typing them on the marketing address; they go to the app address, path and query kept. */
export const APP_PATHS_ON_MARKETING = [
  "/login", "/ativar", "/esqueci-senha", "/redefinir-senha", "/convite", "/auth", "/link-expirado", "/termos", "/acesso-negado",
  "/muitas-tentativas", "/escolher-perfil", "/convites", "/conta", "/aceite", "/avisos", "/instituicao", "/rede", "/parceiro", "/carteirinha", "/verificacao",
] as const;

export function isSitePath(pathname: string): boolean {
  return isUnder(trimTrailingSlash(pathname), "/site");
}

function marketingDecision(pathname: string, appUrl: string, search: string): HostDecision {
  const path = trimTrailingSlash(pathname);
  // `/site/**` is the internal home of the pages: the clean address is the only one (no duplicate content).
  if (isSitePath(path)) return { action: "redirect", to: `${path.slice("/site".length) || "/"}${search}` };
  if ((MARKETING_PATHS as readonly string[]).includes(path)) return { action: "rewrite", to: path === "/" ? "/site" : `/site${path}` };
  if (MARKETING_PASSTHROUGH.some((prefix) => isUnder(path, prefix))) return { action: "next" };
  if (APP_PATHS_ON_MARKETING.some((prefix) => isUnder(path, prefix))) return { action: "redirect", to: `${new URL(appUrl).origin}${pathname}${search}` };
  if (isAdminPath(path) || isUnder(path, "/api")) return { action: "notFound" };
  // Anything else is the site's own 404 page (status 404, same look as the site).
  return { action: "rewrite", to: `/site${path}` };
}

export function hostDecision(kind: HostKind, pathname: string, appEnv: AppEnv, adminUrl?: string, search = "", marketingUrl?: string, appUrl?: string, impersonating = false): HostDecision {
  if (kind === "marketing") return marketingDecision(pathname, appUrl ?? marketingUrl ?? "", search);
  const path = trimTrailingSlash(pathname);

  if (kind === "admin") {
    if (path === "/") return { action: "redirect", to: "/admin" };
    // D157: with a valid support-mode cookie the admin address also shows the person's area; without it, nothing changes.
    const open = ADMIN_HOST_PATHS.some((prefix) => isUnder(path, prefix)) || (impersonating && isImpersonationViewPath(path));
    return open ? { action: "next" } : { action: "notFound" };
  }

  if (kind === "other" && appEnv !== "production") return { action: "next" };

  // D124: the pages live under /site on every other address. Once the marketing address exists they point to it;
  // before that, production answers 404 (nothing changes for a deploy without MARKETING_SITE_URL) and the other environments serve them (previews).
  if (isSitePath(path)) {
    if (marketingUrl) return { action: "redirect", to: `${new URL(marketingUrl).origin}${path.slice("/site".length) || "/"}${search}` };
    return appEnv === "production" ? { action: "notFound" } : { action: "next" };
  }

  if (kind === "single") return { action: "next" };

  if (isAdminPath(path)) {
    if (kind === "other" || !adminUrl) return { action: "notFound" };
    return { action: "redirect", to: `${new URL(adminUrl).origin}${pathname}${search}` };
  }
  return { action: "next" };
}

/**
 * D120: the super admin area asks for the second step (AAL2) in production and on the admin address
 * (also the test one). Test previews, single mode in local/test and CI do not, so PRs can be checked.
 */
export function adminMfaRequired({ appEnv, hostKind }: { appEnv: AppEnv; hostKind: HostKind }): boolean {
  return appEnv === "production" || hostKind === "admin";
}

/**
 * D121: the demo has no super admin. With demo mode on, `/admin` and everything under it answer 404 on
 * any address (there is no admin address either). Null = the demo has no opinion about this path.
 */
export function demoDecision(demo: boolean, pathname: string): HostDecision | null {
  return demo && isAdminPath(pathname) ? { action: "notFound" } : null;
}
