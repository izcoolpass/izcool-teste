import { z } from "zod";

/** D139/D159 — the owner's side of the counter link: the link and the store's devices. */

export const revokeDeviceInput = z.object({ deviceId: z.uuid() });

/** The full address the owner copies: the site address plus `/balcao/<code>`. */
export function counterLinkUrl(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/balcao/${code}`;
}

/** Collisions of a random code are astronomically rare; a few fresh tries are all a use case needs. */
export const CODE_ATTEMPTS = 3;
