import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { toLogoWebp } from "@/shared/infrastructure/image/logo";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { CounterLinkStore, LocationStore, PartnerProfileStore, PartnershipStore, StaffStore } from "../application/ports";
import { createLinkSql, revokeDeviceSql, rotateLinkSql, setAccessCodeSql } from "./counter-link-sql";
import { conflictOf, pgErrorOf } from "./pg-errors";
import { PARTNER_LOGO_MIN_SOURCE, PARTNER_LOGO_OUTPUT } from "../domain/profile";
import {
  changePartnershipSql, createLocationSql, createStaffSql, isCurrentLogoSql, removeLocationSql, setLogoSql, setStaffPinSql, setStaffStatusSql,
  updateLocationSql, updateProfileSql, updateStaffSql,
} from "./partner-sql";

const identity = (actor: { accountId: string; requestIp: string | null }) => ({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined });

async function withConflict<T>(work: () => Promise<T>): Promise<T | { conflict: Record<string, string[]> }> {
  try {
    return await work();
  } catch (error) {
    const conflict = conflictOf(error);
    if (conflict) return conflict;
    throw error;
  }
}

/** Every write runs as the owner's own session, so RLS and the guard triggers stand under the use case. */
export const partnerProfileStore: PartnerProfileStore = {
  update: (actor, input) => withConflict(() => withUserTransaction(identity(actor), (tx) => updateProfileSql(executorOf(tx), actor.partnerId, input))),

  setLogo: (actor, path, upload) =>
    withUserTransaction(identity(actor), async (tx) => {
      const outcome = await setLogoSql(executorOf(tx), actor.partnerId, path);
      if (outcome !== "not_found") await upload();
      return outcome;
    }),

  isCurrentLogo: (viewer, partnerId, path) => withUserTransaction(identity(viewer), (tx) => isCurrentLogoSql(executorOf(tx), partnerId, path)),
};

export const locationStore: LocationStore = {
  create: (actor, input) => withUserTransaction(identity(actor), (tx) => createLocationSql(executorOf(tx), actor.partnerId, input)),
  update: (actor, id, input) => withUserTransaction(identity(actor), (tx) => updateLocationSql(executorOf(tx), actor.partnerId, id, input)),
  remove: (actor, id) => withUserTransaction(identity(actor), (tx) => removeLocationSql(executorOf(tx), actor.partnerId, id)),
};

export const staffStore: StaffStore = {
  create: (actor, input) => withConflict(() => withUserTransaction(identity(actor), (tx) => createStaffSql(executorOf(tx), actor.partnerId, input))),
  update: (actor, id, input) => withConflict(() => withUserTransaction(identity(actor), (tx) => updateStaffSql(executorOf(tx), actor.partnerId, id, input))),
  setPin: (actor, id, pinDigest) => withConflict(() => withUserTransaction(identity(actor), (tx) => setStaffPinSql(executorOf(tx), actor.partnerId, id, pinDigest))),
  setStatus: (actor, id, status) => withConflict(() => withUserTransaction(identity(actor), (tx) => setStaffStatusSql(executorOf(tx), actor.partnerId, id, status))),
};

/** A unique violation on the random code means "draw another": the use case retries in a fresh transaction (this one is aborted). */
async function withCodeTaken<T>(work: () => Promise<T>): Promise<T | "code_taken" | "exists"> {
  try {
    return await work();
  } catch (error) {
    const e = pgErrorOf(error);
    if (e.code === "23505" && (e.constraint_name === "counter_links_code_key" || e.constraint_name === "partner_staff_access_code_key")) return "code_taken";
    if (e.code === "23505" && e.constraint_name === "counter_links_active_key") return "exists";
    throw error;
  }
}

export const counterLinkStore: CounterLinkStore = {
  create: (actor, code) => withCodeTaken(() => withUserTransaction(identity(actor), (tx) => createLinkSql(executorOf(tx), actor.partnerId, actor.accountId, code))),
  async rotate(actor, code) {
    const outcome = await withCodeTaken(() => withUserTransaction(identity(actor), (tx) => rotateLinkSql(executorOf(tx), actor.partnerId, actor.accountId, code)));
    // A concurrent rotation that committed first leaves no active link to revoke on the second: same answer as "no link".
    return outcome === "exists" ? "no_link" : outcome;
  },
  async setAccessCode(actor, staffId, digest) {
    const outcome = await withCodeTaken(() => withUserTransaction(identity(actor), (tx) => setAccessCodeSql(executorOf(tx), actor.partnerId, staffId, digest)));
    return outcome === "exists" ? "code_taken" : outcome;
  },
  revokeDevice: (actor, staffId, deviceId) => withUserTransaction(identity(actor), (tx) => revokeDeviceSql(executorOf(tx), actor.partnerId, staffId, deviceId)),
};

export const partnershipStore: PartnershipStore = {
  async change(actor, partnershipId, side, decide, reason) {
    try {
      return await withUserTransaction(identity(actor), (tx) => changePartnershipSql(executorOf(tx), partnershipId, side, decide, reason));
    } catch (error) {
      // The guard trigger refused a transition the use case table allowed: same answer, nothing changed.
      if (pgErrorOf(error).hint === "partnership_transition") return "refused";
      throw error;
    }
  },
};

export const partnerLogoProcessor = {
  logo: (bytes: Uint8Array) => toLogoWebp(bytes, { size: PARTNER_LOGO_OUTPUT, minSide: PARTNER_LOGO_MIN_SOURCE }),
};
