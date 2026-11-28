import "server-only";
import { signValue, verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { serverEnv } from "@/shared/infrastructure/env";
import { PHOTO_PATH_PREFIX, PHOTO_TOKEN_MS } from "../domain/shift";

const PURPOSE = "counter_photo";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PhotoLink {
  photoId: string;
  partnerId: string;
  staffId: string;
  expiresAt: number;
}

/** Who the link was issued to: the owner's account session (`/parceiro`) or a released device (`/balcao/<code>`, D139). It is signed into the payload. */
export type PhotoOrigin = "account" | "device";
const TAG = { account: "a", device: "d" } as const;

/** `/parceiro/balcao/foto/<token>`, or `/balcao/<code>/foto/<token>` for a link, always inside the shift cookie's path: bound to one photo, one store, one attendant and one origin, for ten minutes. */
export function signPhotoLink(photoId: string, partnerId: string, staffId: string, now: number, origin: PhotoOrigin = "account", prefix: string = PHOTO_PATH_PREFIX): string {
  const env = serverEnv();
  return `${prefix}/${signValue([TAG[origin], photoId, partnerId, staffId, now + PHOTO_TOKEN_MS].join("|"), PURPOSE, env.COOKIE_KEYS, env.COOKIE_ACTIVE_KID)}`;
}

/** Null for anything that is not a link of THIS origin: a token signed for /parceiro never verifies under /balcao, and the other way around. */
export function readPhotoLink(token: string, origin: PhotoOrigin = "account"): PhotoLink | null {
  const value = verifyValue(token, PURPOSE, serverEnv().COOKIE_KEYS);
  const [tag, photoId, partnerId, staffId, exp] = value?.split("|") ?? [];
  const expiresAt = Number(exp);
  if (tag !== TAG[origin] || ![photoId, partnerId, staffId].every((id) => id !== undefined && UUID.test(id)) || !Number.isSafeInteger(expiresAt)) return null;
  return { photoId: photoId!, partnerId: partnerId!, staffId: staffId!, expiresAt };
}
