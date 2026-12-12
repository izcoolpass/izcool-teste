import "server-only";
import { after } from "next/server";
import { guardianshipDeps } from "@/modules/guardianship";
import { deliverOutbox, type Actor } from "@/modules/identity";
import { cpfProtector } from "@/modules/membership";
import { rateLimiter, securityEvents } from "@/modules/security";
import { isDemoMode } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import type { DependentDeps, EnableDeps, HolderActor, PlatformActor, SlotDecider, SlotRequestDeps, StaffActor } from "../application/ports";
import { enableStore } from "./enable-store";
import { privilegedDependentStore, privilegedSlotRequestStore } from "./privileged-dependent-store";

export function dependentDeps(): DependentDeps {
  // The invite and the account lookup of an adult dependent are the guardians' (D134): same D114 comparison, same unconfirmed Auth user.
  const guardians = guardianshipDeps();
  return {
    store: privilegedDependentStore,
    accounts: { byEmail: (email) => guardians.store.accountByEmail(email), ensureUser: (email, name) => guardians.authUsers.ensureUser(email, name) },
    cpf: cpfProtector,
    limiter: rateLimiter,
    events: securityEvents,
    // After the response is sent: nobody waits on the e-mail provider.
    outbox: { deliverSoon: () => after(() => deliverOutbox(5, { newestFirst: true }).catch((e: unknown) => log.error("outbox kick failed", {}, e))) },
    demo: isDemoMode(),
  };
}

export function slotRequestDeps(): SlotRequestDeps {
  return { store: privilegedSlotRequestStore, limiter: rateLimiter, events: securityEvents };
}

/** D160 — who decides a slot release and switches the form: the institution's `school_admin` (school from the profile) or the super admin. */
export function slotDeciderActor(actor: Actor): SlotDecider {
  const p = actor.profile;
  const base = { accountId: actor.accountId, requestIp: actor.requestIp, clientKind: p.clientKind };
  if (p.kind === "role" && p.role === "school_admin") return { ...base, by: "institution", schoolId: p.schoolId };
  if (p.kind === "role" && p.role === "super_admin") return { ...base, by: "platform", schoolId: null };
  return { ...base, by: null, schoolId: null };
}

export function enableDeps(): EnableDeps {
  return { store: enableStore, limiter: rateLimiter };
}

/**
 * The holder: the active profile must be the account's OWN student or employee card (D144). A guardian
 * profile (the ward is not the holder), a dependent card and every staff profile yield no card and every
 * use case refuses it. The ids come from the session, never from input.
 */
export function holderActor(actor: Actor): HolderActor {
  const p = actor.profile;
  const card = p.kind === "card" && (p.memberKind === "student" || p.memberKind === "employee") && p.status === "active" ? p : null;
  return { accountId: actor.accountId, requestIp: actor.requestIp, memberId: card?.id ?? null, schoolId: card?.schoolId ?? null, clientKind: p.clientKind };
}

/** Coordination (RH) and secretaria of the active school; any other profile yields no school and every use case refuses it. */
export function staffActor(actor: Actor): StaffActor {
  const p = actor.profile;
  const schoolId = p.kind === "role" && (p.role === "school_admin" || p.role === "school_staff") ? p.schoolId : null;
  return { accountId: actor.accountId, requestIp: actor.requestIp, schoolId, clientKind: p.clientKind };
}

/** Platform work: only the super admin profile may switch dependents on (D144). */
export function platformActor(actor: Actor): PlatformActor {
  return { accountId: actor.accountId, requestIp: actor.requestIp, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}
