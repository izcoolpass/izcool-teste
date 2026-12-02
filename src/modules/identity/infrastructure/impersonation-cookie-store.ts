import "server-only";
import { cookies } from "next/headers";
import { IMPERSONATION_COOKIE, IMPERSONATION_MAX_AGE_SECONDS, signImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";
import { serverEnv } from "@/shared/infrastructure/env";
import { secureCookies } from "@/shared/infrastructure/supabase/cookie-policy";

/** D157: marks this browser as "in a support-mode window" (signed, HttpOnly, 30 minutes like the window). */
export async function setImpersonationCookie(windowId: string, adminAccountId: string): Promise<void> {
  const env = serverEnv();
  (await cookies()).set(IMPERSONATION_COOKIE, signImpersonationCookie({ id: windowId, adminAccountId }, env.COOKIE_KEYS, env.COOKIE_ACTIVE_KID), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(env.NEXT_PUBLIC_SITE_URL),
    maxAge: IMPERSONATION_MAX_AGE_SECONDS,
  });
}

export async function clearImpersonationCookie(): Promise<void> {
  (await cookies()).delete(IMPERSONATION_COOKIE);
}
