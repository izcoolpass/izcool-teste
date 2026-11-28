import "server-only";
import { cookies } from "next/headers";
import { signValue, verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { serverEnv } from "@/shared/infrastructure/env";
import { secureCookies } from "@/shared/infrastructure/supabase/cookie-policy";
import type { DeviceCookie, ShiftCookie } from "../application/ports";
import { decodeShift, encodeShift, linkPath, SHIFT_COOKIE_PATH } from "../domain/shift";

export const SHIFT_COOKIE = "up_shift";
export const LINK_SHIFT_COOKIE = "up_counter_shift";
export const DEVICE_COOKIE = "up_counter_device";
const PURPOSE = "counter_shift";
const DEVICE_PURPOSE = "counter_device";
/** A device stays released 30 days after its last use: the cookie is renewed on each shift (`renewDeviceCookie`) and the database decides. */
const DEVICE_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/**
 * The shift lives in a signed, HttpOnly, SameSite=Strict session cookie scoped to the area it opened
 * in (the owner's `/parceiro`, or one counter link `/balcao/<code>`). It names the attendant; it
 * grants nothing the database does not re-check on every action.
 */
function shiftCookieAt(name: string, path: string): ShiftCookie {
  return {
    async read() {
      const env = serverEnv();
      return decodeShift(verifyValue((await cookies()).get(name)?.value, PURPOSE, env.COOKIE_KEYS));
    },
    async write(shift) {
      const env = serverEnv();
      (await cookies()).set(name, signValue(encodeShift(shift), PURPOSE, env.COOKIE_KEYS, env.COOKIE_ACTIVE_KID), {
        path, httpOnly: true, sameSite: "strict", secure: secureCookies(env.NEXT_PUBLIC_SITE_URL),
      });
    },
    async clear() {
      (await cookies()).delete({ name, path });
    },
  };
}

export const shiftCookie: ShiftCookie = shiftCookieAt(SHIFT_COOKIE, SHIFT_COOKIE_PATH);
export const linkShiftCookie = (code: string): ShiftCookie => shiftCookieAt(LINK_SHIFT_COOKIE, linkPath(code));

/** D139 — the device token, signed, HttpOnly, SameSite=Strict, scoped to the link and kept 30 days. The database stores only its HMAC. */
export const deviceCookie: DeviceCookie = {
  async read() {
    const env = serverEnv();
    return verifyValue((await cookies()).get(DEVICE_COOKIE)?.value, DEVICE_PURPOSE, env.COOKIE_KEYS);
  },
  async write(code, token) {
    const env = serverEnv();
    (await cookies()).set(DEVICE_COOKIE, signValue(token, DEVICE_PURPOSE, env.COOKIE_KEYS, env.COOKIE_ACTIVE_KID), {
      path: linkPath(code), httpOnly: true, sameSite: "strict", secure: secureCookies(env.NEXT_PUBLIC_SITE_URL), maxAge: DEVICE_COOKIE_MAX_AGE,
    });
  },
};
