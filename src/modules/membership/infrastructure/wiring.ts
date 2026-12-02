import "server-only";
import { randomUUID } from "node:crypto";
import { guardianImportPort } from "@/modules/guardianship";
import { openCardOf, type Actor } from "@/modules/identity";
import { rateLimiter, securityEvents } from "@/modules/security";
import { analytics } from "@/shared/infrastructure/analytics";
import { isDemoMode, serverEnv } from "@/shared/infrastructure/env";
import type { MemberEditDeps, MemberEditHistory, PlatformActor } from "../application/edit-ports";
import type { ErasureActor, ErasureDeps, MemberSelf, MembershipActor, MembershipDeps, PhotoViewer } from "../application/ports";
import { activationCodeCrypto, activationCodeStore } from "./activation-code-store";
import { changeRequestStore } from "./change-request-store";
import { cpfProtector, requestedValueSealer } from "./cpf-crypto";
import { importStore, importTokens, sha256Hex } from "./import-store";
import { memberEditHistory, memberEditStore } from "./member-edit-store";
import { memberStore } from "./member-store";
import { photoProcessor, photoStore } from "./photo-store";
import { erasureStore } from "./privileged-erasure-store";
import { erasedAccounts } from "./privileged-erased-accounts";
import { photoFiles } from "./privileged-photo-files";

export function membershipDeps(): MembershipDeps {
  return {
    store: memberStore, cpf: cpfProtector, limiter: rateLimiter, events: securityEvents, analytics: analytics(),
    imports: importStore, guardians: guardianImportPort, tokens: importTokens, codes: activationCodeStore, codeCrypto: activationCodeCrypto,
    requests: changeRequestStore, requestedValue: requestedValueSealer, photos: photoStore, photoFiles, images: photoProcessor,
    demo: isDemoMode(), newId: () => randomUUID(), hash: sha256Hex, now: () => Date.now(),
  };
}

/**
 * The school a staff profile acts on. Only coordination and the office (school_admin/school_staff)
 * get one; any other profile yields null and every membership use case refuses it.
 */
export function membershipActor(actor: Actor): MembershipActor {
  const p = actor.profile;
  const schoolId = p.kind === "role" && (p.role === "school_admin" || p.role === "school_staff") ? p.schoolId : null;
  return { accountId: actor.accountId, requestIp: actor.requestIp, schoolId, clientKind: p.clientKind };
}

/**
 * The card a member acts on: the active card profile, the ward's card of a guardian profile (D134), or
 * nothing (every member use case refuses it). The ids come from the session, never from input.
 */
export function memberSelf(actor: Actor): MemberSelf {
  const card = openCardOf(actor.profile);
  return { accountId: actor.accountId, requestIp: actor.requestIp, memberId: card?.memberId ?? null, schoolId: card?.schoolId ?? null };
}

/** Who asks for a photo file (D90): the active card's holder, or staff of the active school. */
export function photoViewer(actor: Actor): PhotoViewer {
  return { accountId: actor.accountId, budgetAccountId: actor.impersonation?.adminAccountId, requestIp: actor.requestIp, memberId: memberSelf(actor).memberId, schoolId: membershipActor(actor).schoolId };
}

/** Where a printed code is used, as people type it: "app.exemplo.com.br/ativar". */
export function activationUrl(): string {
  return `${new URL(serverEnv().NEXT_PUBLIC_SITE_URL).host}/ativar`;
}

export function erasureDeps(): ErasureDeps {
  return { erasures: erasureStore, photoFiles, accounts: erasedAccounts, limiter: rateLimiter, events: securityEvents };
}

/** Erasure is platform work: only the super admin profile may ask for it (D100). */
export function erasureActor(actor: Actor): ErasureActor {
  return { accountId: actor.accountId, requestIp: actor.requestIp, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}

/** D128 — what editing a member needs (a separate bag, so the other use cases keep their small one). */
export function memberEditDeps(): MemberEditDeps {
  return { store: memberStore, cpf: cpfProtector, limiter: rateLimiter, events: securityEvents, edits: memberEditStore };
}

export const editHistory: MemberEditHistory = memberEditHistory;

/** D128 — the platform admin editing a member as support; every other profile is refused by the use case. */
export function platformActor(actor: Actor): PlatformActor {
  return { accountId: actor.accountId, requestIp: actor.requestIp, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}
