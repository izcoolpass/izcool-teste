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
