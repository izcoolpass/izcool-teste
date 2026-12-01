import { safeReturnPath, withoutQuery } from "@/shared/kernel/return-path";

export const ADMIN_HOME = "/admin";

/**
 * Where to go after the second step: the originally requested path when it is an internal /admin page
 * (never the verification pages themselves, which would loop), otherwise the admin home.
 */
export function safeAdminNext(value: string | null | undefined): string {
  const path = safeReturnPath(value);
  if (!path) return ADMIN_HOME;
  const pathname = withoutQuery(path);
  if (pathname !== ADMIN_HOME && !pathname.startsWith(`${ADMIN_HOME}/`)) return ADMIN_HOME;
  if (pathname.split("/").includes("..")) return ADMIN_HOME;
  if (pathname === `${ADMIN_HOME}/verificacao` || pathname.startsWith(`${ADMIN_HOME}/verificacao/`)) return ADMIN_HOME;
  return path;
}

/** D154: the second-step pages of the other areas (optional, turned on in "Minha conta"). */
export const APP_VERIFICATION_BASE = "/verificacao";

/**
 * Where to go after the second step outside the admin area: an internal path that is neither an admin page
 * nor a verification page (both would loop or deny), otherwise `home` (the area's own home).
 */
export function safeAppNext(value: string | null | undefined, home: string): string {
  const path = safeReturnPath(value);
  if (!path) return home;
  const pathname = withoutQuery(path);
  const inside = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (pathname.split("/").includes("..") || inside(APP_VERIFICATION_BASE) || inside(ADMIN_HOME)) return home;
  return path;
}
