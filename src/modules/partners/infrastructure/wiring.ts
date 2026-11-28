import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { deliverOutbox, type Actor } from "@/modules/identity";
import { rateLimiter, securityEvents } from "@/modules/security";
import { counterAccess } from "@/shared/infrastructure/crypto/counter-access";
import { digest } from "@/shared/infrastructure/crypto/pii";
import { isDemoMode, serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import type { PartnerEditDeps } from "../application/edit-ports";
import type { PartnerActor, PartnersDeps, SchoolPartnersActor } from "../application/ports";
import { privilegedInviteStore } from "./privileged-invite-store";
import { partnerAuthUsers } from "./privileged-partner-auth";
import { partnerLogoFiles } from "./privileged-partner-files";
import { partnerEditStore } from "./partner-edit-store";
import { counterLinkStore, locationStore, partnerLogoProcessor, partnerProfileStore, partnershipStore, staffStore } from "./partner-store";

export function partnersDeps(): PartnersDeps {
  return {
    profile: partnerProfileStore,
    locations: locationStore,
    staff: staffStore,
    counterLinks: counterLinkStore,
    partnerships: partnershipStore,
    invites: privilegedInviteStore,
    authUsers: partnerAuthUsers,
    logoFiles: partnerLogoFiles,
    images: partnerLogoProcessor,
    // After the response is sent: the coordinator never waits on Auth's email API.
    outbox: { deliverSoon: () => after(() => deliverOutbox(5).catch((e: unknown) => log.error("outbox kick failed", {}, e))) },
    // HMAC(store ‖ PIN): the same PIN in two stores gives two digests, and a digest cannot be replayed elsewhere (V11).
    pinDigest: (partnerId, pin) => digest(`${partnerId}:${pin}`, serverEnv().PII_HMAC_KEY, "pin"),
    newLinkCode: counterAccess.linkCode,
    newAccessCode: counterAccess.accessCode,
    accessCodeDigest: counterAccess.accessCodeDigest,
    newId: () => randomUUID(),
    limiter: rateLimiter,
    events: securityEvents,
    demo: isDemoMode(),
  };
}

/** The owner of the active store. `partnerId` comes from the profile, never from input. */
export function partnerActor(actor: Actor): PartnerActor {
  const p = actor.profile;
  return { accountId: actor.accountId, requestIp: actor.requestIp, partnerId: p.kind === "role" && p.role === "partner_owner" ? p.partnerId : null };
}

/** The active school's coordination (school_admin) — the only role that invites and manages stores. */
export function schoolPartnersActor(actor: Actor): SchoolPartnersActor {
  const p = actor.profile;
  const staff = p.kind === "role" && (p.role === "school_admin" || p.role === "school_staff");
  return { accountId: actor.accountId, requestIp: actor.requestIp, schoolId: staff ? p.schoolId : null, isCoordinator: staff && p.role === "school_admin" };
}

/** D133: what the super admin's store edit needs. */
export function partnerEditDeps(): PartnerEditDeps {
  return { edits: partnerEditStore };
}
