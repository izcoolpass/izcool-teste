import { signValue, verifyValue } from "../crypto/signed-value";
import type { Keyring } from "../crypto/pii";

/** D157: the signed cookie that says "this browser is in a support-mode window". The window itself lives in the database. */
export const IMPERSONATION_COOKIE = "up_imp";
export const IMPERSONATION_PURPOSE = "impersonation";
/** Same as the window: 30 minutes, never renewed. */
export const IMPERSONATION_MAX_AGE_SECONDS = 30 * 60;

/** Internal request header set ONLY by the proxy (and stripped from client requests) on the pages shown in support mode. */
export const IMPERSONATING_HEADER = "x-impersonating";

export interface ImpersonationCookie {
  /** `app.impersonation_sessions.id` */
  id: string;
  adminAccountId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function signImpersonationCookie(value: ImpersonationCookie, ring: Keyring, activeKid: string): string {
  return signValue(`${value.id}|${value.adminAccountId}`, IMPERSONATION_PURPOSE, ring, activeKid);
}

/** Null for a missing, forged or malformed cookie (fails closed). Whether the window is still live is the database's call. */
export function readImpersonationCookie(token: string | null | undefined, ring: Keyring): ImpersonationCookie | null {
  const [id, adminAccountId, extra] = verifyValue(token, IMPERSONATION_PURPOSE, ring)?.split("|") ?? [];
  if (!id || !adminAccountId || extra !== undefined || !UUID.test(id) || !UUID.test(adminAccountId)) return null;
  return { id, adminAccountId };
}
