import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { deliverOutbox, type Actor } from "@/modules/identity";
import { rateLimiter, securityEvents } from "@/modules/security";
import { isDemoMode } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import type { NetworkReportDeps } from "../application/network-report";
import type { SchoolEditDeps } from "../application/edit-ports";
import type { NetworkNoticeActor, NetworkNoticePrefsDeps } from "../application/network-notice-prefs";
import type { NetworkDeps } from "../application/network-ports";
import type { TenancyActor, TenancyDeps } from "../application/ports";
import type { RoleInvitationDeps } from "../application/role-invitation-ports";
import type { SettingsActor, SettingsDeps } from "../application/settings-ports";
import { privilegedAuthUsers } from "./privileged-auth-users";
import { networkNoticePrefsStore } from "./network-notice-prefs-store";
import { networkSchools } from "./network-queries";
import { logoFiles } from "./privileged-logo-files";
import { privilegedRoleInvitationStore } from "./privileged-role-invitations";
import { privilegedNetworkStore } from "./privileged-network-store";
import { privilegedSchoolStore } from "./privileged-school-store";
import { schoolEditStore } from "./school-edit-store";
import { schoolStatusStore } from "./school-status-store";
import { logoProcessor, schoolSettingsStore } from "./settings-store";

export function tenancyDeps(): TenancyDeps {
  return {
    store: { ...privilegedSchoolStore, ...schoolStatusStore },
    authUsers: privilegedAuthUsers,
    demo: isDemoMode(),
    // After the response is sent: the operator never waits on Auth's email API.
    outbox: { deliverSoon: () => after(() => deliverOutbox(5).catch((e: unknown) => log.error("outbox kick failed", {}, e))) },
  };
}

/** D146: networks and their administrators (super admin). */
export function networkDeps(): NetworkDeps {
  const { outbox, authUsers, demo } = tenancyDeps();
  return { store: privilegedNetworkStore, authUsers, outbox, ...(demo === undefined ? {} : { demo }) };
}

/** D175: accepting, declining, renewing and taking back role invitations. */
export function roleInvitationDeps(): RoleInvitationDeps {
  return { store: privilegedRoleInvitationStore, limiter: rateLimiter, events: securityEvents, outbox: tenancyDeps().outbox };
}

export function tenancyActor(actor: Actor): TenancyActor {
  return {
    accountId: actor.accountId,
    requestIp: actor.requestIp,
    isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin",
  };
}

export function networkReportDeps(): NetworkReportDeps {
  return {
    units: async (viewer, period) => (await networkSchools(viewer, period)).schools,
    limiter: rateLimiter,
    events: securityEvents,
    now: () => new Date(),
  };
}

export function settingsDeps(): SettingsDeps {
  return { settings: schoolSettingsStore, logoFiles, images: logoProcessor, limiter: rateLimiter, events: securityEvents, newId: () => randomUUID(), demo: isDemoMode() };
}

/** Staff of the active school; only the coordination (school_admin) may change its configuration. */
export function settingsActor(actor: Actor): SettingsActor {
  const p = actor.profile;
  const staff = p.kind === "role" && (p.role === "school_admin" || p.role === "school_staff");
  return { accountId: actor.accountId, requestIp: actor.requestIp, schoolId: staff ? p.schoolId : null, isCoordinator: staff && p.role === "school_admin", clientKind: p.clientKind };
}

/** D133: what the super admin's school edit needs. */
export function schoolEditDeps(): SchoolEditDeps {
  return { edits: schoolEditStore };
}

/** D181: the administrator's switches for the notices; the network comes from the active profile, never from input. */
export function networkNoticeDeps(): NetworkNoticePrefsDeps {
  return { store: networkNoticePrefsStore, limiter: rateLimiter };
}

export function networkNoticeActor(actor: Actor): NetworkNoticeActor {
  return { accountId: actor.accountId, networkId: actor.profile.kind === "role" && actor.profile.role === "network_admin" ? actor.profile.networkId : null };
}
