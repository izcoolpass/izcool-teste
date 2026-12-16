import { NextResponse, type NextRequest } from "next/server";
import { demoDecision, hostDecision, isImpersonationViewPath, isSitePath, type HostKind } from "@/shared/config/hosts";
import { ROUTE_ACCESS } from "@/shared/config/routes";
import { findRouteRule } from "@/shared/domain/access";
import { serverEnv } from "@/shared/infrastructure/env";
import { buildCsp, generateNonce } from "@/shared/infrastructure/http/csp";
import {
  MAINTENANCE_BYPASS_COOKIE,
  MAINTENANCE_PATH,
  decideMaintenance,
} from "@/shared/infrastructure/http/maintenance";
import { IMPERSONATING_HEADER, IMPERSONATION_COOKIE, readImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";
import { requestHostKind } from "@/shared/infrastructure/http/request-host";
import { hasAuthCookie, refreshAuthCookies } from "@/shared/infrastructure/supabase/proxy-session";

/** Files that set their own browser lifetime: private ones (D90, D91, D102) and the public site images and icons, which are immutable (D130, D131). */
const PRIVATE_FILE_PREFIXES = ["/api/fotos/", "/api/logos/", "/api/parceiros/", "/api/site-assets/", "/api/brand-icon/"];
/** Set here and only here: a client-sent copy must never reach the app (M3). */
const INTERNAL_REQUEST_HEADERS = ["x-nonce", "x-pathname", "x-surface", "content-security-policy", IMPERSONATING_HEADER];

/** Router prefetches: same gate and headers, but no Auth round trip (they are speculative). */
function isPrefetch(headers: Headers): boolean {
  return headers.has("next-router-prefetch") || headers.get("purpose") === "prefetch";
}

/**
 * Request pipeline: maintenance gate → "signed in at all?" gate (ROUTE_ACCESS, fail closed) →
 * session refresh → per-request CSP nonce → response headers. It runs for EVERY matched request,
 * prefetches included: a request header must never be a way around the gate or the headers (M3).
 * Authorization is NOT decided here: every page, action and handler calls `requireActor`
 * (Next.js docs: Server Functions must verify auth themselves).
 */
export async function proxy(request: NextRequest) {
  const env = serverEnv();
  // D119: the address decides what opens, before anything else (maintenance, session, route access).
  const kind = requestHostKind(request.headers, env, request.nextUrl.hostname);
  const { pathname, search } = request.nextUrl;
  const demo = env.DEMO_MODE === "on";
  // D157: a validly signed support-mode cookie (whether its window is still live is the guard's call, per request).
  const impersonating = readImpersonationCookie(request.cookies.get(IMPERSONATION_COOKIE)?.value, env.COOKIE_KEYS) !== null;
  const decision = demoDecision(demo, pathname) ?? hostDecision(kind, pathname, env.APP_ENV, env.ADMIN_SITE_URL, search, env.MARKETING_SITE_URL, env.NEXT_PUBLIC_SITE_URL, impersonating);
  // Support mode shows the person's pages read only: nothing but GET/HEAD and no Server Action reaches them (the guard records the attempt).
  const viewing = impersonating && isImpersonationViewPath(pathname);
  // Server Actions go on to the guard, which records the attempt and explains it; the read-only transaction is the last line.
  if (viewing && !["GET", "HEAD"].includes(request.method) && !request.headers.has("next-action")) return new NextResponse(null, { status: 403 });
  let response: NextResponse;
  if (decision.action === "notFound") response = new NextResponse(null, { status: 404 });
  else if (decision.action === "redirect") response = NextResponse.redirect(new URL(decision.to, request.url), 307);
  else response = await pipeline(request, env, kind, decision.action === "rewrite" ? decision.to : null, viewing);
  // D121: the demo is never indexed, whatever the path.
  if (kind === "admin" || demo) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * `rewriteTo` (D124) is the internal path a marketing address maps to (`/alunos` → `/site/alunos`): the
 * route-access rule and the "site" surface follow it, while `x-pathname` keeps what the visitor typed.
 */
async function pipeline(request: NextRequest, env: ReturnType<typeof serverEnv>, kind: HostKind, rewriteTo: string | null, viewing: boolean) {
  const isProduction = env.APP_ENV === "production";
  const { pathname, search } = request.nextUrl;
  const servedPath = rewriteTo ?? pathname;

  const maintenance = decideMaintenance({
    enabled: env.MAINTENANCE_MODE === "on",
    retryAfterSeconds: env.MAINTENANCE_RETRY_AFTER,
    bypassToken: env.MAINTENANCE_BYPASS_TOKEN,
    url: request.nextUrl,
    bypassCookie: request.cookies.get(MAINTENANCE_BYPASS_COOKIE)?.value,
  });

  if (maintenance.kind === "grant-bypass") {
    const response = NextResponse.redirect(maintenance.cleanUrl, 307);
    response.cookies.set(MAINTENANCE_BYPASS_COOKIE, maintenance.cookieValue, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
    return response;
  }

  const signedIn = hasAuthCookie(request.cookies.getAll().map((c) => c.name));
  const rule = findRouteRule(ROUTE_ACCESS, servedPath);
  if (maintenance.kind !== "block" && rule?.access.kind !== "public" && !signedIn) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login, 307);
  }

  const refreshed = signedIn && maintenance.kind !== "block" && !isPrefetch(request.headers) ? await refreshAuthCookies(request, env) : [];

  const nonce = generateNonce();
  const csp = buildCsp({
    nonce,
    isDev: process.env.NODE_ENV === "development",
    reportUri: env.CSP_REPORT_URI,
  });

  const requestHeaders = new Headers(request.headers);
  for (const name of INTERNAL_REQUEST_HEADERS) requestHeaders.delete(name);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-pathname", `${pathname}${search}`.slice(0, 300));
  if (isSitePath(servedPath)) requestHeaders.set("x-surface", "site");
  if (viewing) requestHeaders.set(IMPERSONATING_HEADER, "1");
  requestHeaders.set("Content-Security-Policy", csp);

  const response =
    maintenance.kind === "block"
      ? NextResponse.rewrite(new URL(MAINTENANCE_PATH, request.url), {
          status: 503,
          request: { headers: requestHeaders },
          headers: { "Retry-After": String(maintenance.retryAfterSeconds) },
        })
      : rewriteTo
        ? NextResponse.rewrite(new URL(rewriteTo, request.url), { request: { headers: requestHeaders } })
        : NextResponse.next({ request: { headers: requestHeaders } });

  for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
  response.headers.set("Content-Security-Policy", csp);
  // Only the public landing page may be indexed (SPECKS V21), and D124: the marketing address, which is a site meant to be found.
  if (pathname !== "/" && kind !== "marketing") response.headers.set("X-Robots-Tag", "noindex, nofollow");
  // Pages that render per-user data must never be stored by shared caches.
  if (signedIn && !PRIVATE_FILE_PREFIXES.some((p) => pathname.startsWith(p))) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  // No `missing` clause on purpose (M3): a client could send the prefetch headers to skip the proxy.
  // `monitoring` + `sentry-tunnel` (Sentry tunnel) and `ingest` (PostHog proxy) are pure pass-throughs to third parties: no session
  // refresh, no cookies, no Cache-Control from this pipeline. Both are public in ROUTE_ACCESS as well.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|brand/|icon.svg|apple-icon.png|opengraph-image|twitter-image|sw.js|offline.html|offline.css|offline.js|manifest.webmanifest|robots.txt|monitoring(?:/|$)|sentry-tunnel(?:/|$)|ingest(?:/|$)).*)"],
};
