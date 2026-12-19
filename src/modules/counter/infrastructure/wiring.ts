import "server-only";
import type { Actor } from "@/modules/identity";
import { analytics } from "@/shared/infrastructure/analytics";
import { metricCounter } from "@/shared/infrastructure/privileged-metrics";
import { rateLimiter, securityEvents } from "@/modules/security";
import { counterAccess } from "@/shared/infrastructure/crypto/counter-access";
import type { CounterDeps, LinkDeps, OfflineDeps, OwnerActor } from "../application/ports";
import { hashCode, newSnapshotKey, signSyncToken, verifySyncToken } from "./offline-crypto";
import { offlineStore } from "./privileged-offline-store";
import { linkPhotoPrefix } from "../domain/shift";
import { counterDigests } from "./digests";
import { counterStore } from "./privileged-counter-store";
import { readCounterPhoto } from "./privileged-counter-photo";
import { readPhotoLink, signPhotoLink } from "./photo-link";
import { photoNotices } from "./privileged-photo-notices";
import { linkStore } from "./privileged-link-store";
import { deviceCookie, linkShiftCookie, shiftCookie } from "./shift-cookie";

export function counterDeps(): CounterDeps {
  return {
    store: counterStore,
    shifts: shiftCookie,
    pinDigest: counterDigests.pin,
    inputDigest: counterDigests.input,
    cpfDigest: counterDigests.cpf,
    photoLink: (photoId, partnerId, staffId) => signPhotoLink(photoId, partnerId, staffId, Date.now(), "account"),
    parsePhotoLink: (token) => readPhotoLink(token, "account"),
    readPhoto: readCounterPhoto,
    now: () => Date.now(),
    limiter: rateLimiter,
    events: securityEvents,
    analytics: analytics(),
    metrics: metricCounter,
    photoNotices,
  };
}

/** D139 — the deps of one counter link: the shift cookie and the photo links live under `/balcao/<code>`. */
export function counterLinkDeps(code: string): LinkDeps {
  const base = counterDeps();
  return {
    ...base,
    shifts: linkShiftCookie(code),
    photoLink: (photoId, partnerId, staffId) => signPhotoLink(photoId, partnerId, staffId, Date.now(), "device", linkPhotoPrefix(code)),
    parsePhotoLink: (token) => readPhotoLink(token, "device"),
    links: linkStore,
    deviceCookie,
    newDeviceToken: counterAccess.deviceToken,
    deviceTokenDigest: counterAccess.deviceTokenDigest,
    accessCodeDigest: counterAccess.accessCodeDigest,
  };
}

/** The store's own device. `partnerId` comes from the profile, never from input. */
export function counterActor(actor: Actor): OwnerActor {
  const p = actor.profile;
  return { accountId: actor.accountId, requestIp: actor.requestIp, partnerId: p.kind === "role" && p.role === "partner_owner" ? p.partnerId : null };
}

/** D156 — the deps of the offline counter of one link. */
export function offlineLinkDeps(code: string): OfflineDeps {
  return { ...counterLinkDeps(code), offline: offlineStore, newSnapshotKey, hashCode, signSyncToken, verifySyncToken };
}
