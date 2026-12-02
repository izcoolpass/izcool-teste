import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { clearImpersonationCookie, endImpersonation, requireActor } from "@/modules/identity";
import { serverEnv } from "@/shared/infrastructure/env";
import { IMPERSONATION_COOKIE, readImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";

/** Same-origin check for a plain form POST (route handlers have no built-in one, unlike Server Actions). */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * D157 — "Encerrar" in the support-mode banner. POST only, super admin only: ends the admin's own window (idempotent),
 * drops the cookie and goes back to the account that was being viewed.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new NextResponse(null, { status: 403 });
  const admin = await requireActor("admin");
  const cookie = readImpersonationCookie((await cookies()).get(IMPERSONATION_COOKIE)?.value, serverEnv().COOKIE_KEYS);
  const target = cookie && cookie.adminAccountId === admin.accountId ? await endImpersonation({ accountId: admin.accountId, sessionId: admin.sessionId, requestIp: admin.requestIp ?? undefined }, cookie.id) : null;
  await clearImpersonationCookie();
  return NextResponse.redirect(new URL(target ? `/admin/contas/${target}` : "/admin/contas", request.url), 303);
}
