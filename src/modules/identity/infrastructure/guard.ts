import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { mfaPolicy, securityEvents } from "@/modules/security";
import type { Area } from "@/shared/domain/access";
import { adminMfaRequired } from "@/shared/config/hosts";
import { verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { IMPERSONATING_HEADER, IMPERSONATION_COOKIE, readImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";
import { serverEnv } from "@/shared/infrastructure/env";
import { currentHostKind } from "@/shared/infrastructure/http/current-host";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { withoutQuery } from "@/shared/kernel/return-path";
import type { AuthClaims, SessionContext } from "../application/ports";
import type { ImpersonationInfo } from "../domain/impersonation";
import { areaOf, profileKey, resolveActiveProfile, type Profile, type ProfileResolution } from "../domain/profiles";
import { checkImpersonation, loadTargetContext } from "./impersonation-repo";
import { loadSessionContext } from "./session-context-repo";
import { readClaims } from "./supabase-session";

export const PROFILE_COOKIE = "up_profile";
export const PROFILE_PURPOSE = "profile";

export type SessionState =
  | { kind: "anonymous" }
  /** Signed in at Auth, but the session was revoked or the account row is gone. */
  | { kind: "revoked" }
  | { kind: "suspended"; claims: AuthClaims; context: SessionContext }
  | { kind: "invited"; claims: AuthClaims; context: SessionContext }
  | { kind: "active"; claims: AuthClaims; context: SessionContext; resolution: ProfileResolution };

/** The request's identity, computed once per request (React cache): 1 JWT check + 1 DB round trip. */
export const sessionState = cache(async (): Promise<SessionState> => {
  const claims = await readClaims();
  if (!claims) return { kind: "anonymous" };
  const context = await loadSessionContext(claims);
  if (!context || !context.sessionLive) return { kind: "revoked" };
  if (context.account.status === "suspended") return { kind: "suspended", claims, context };
  if (context.account.status === "invited") return { kind: "invited", claims, context };
  const signed = verifyValue((await cookies()).get(PROFILE_COOKIE)?.value, PROFILE_PURPOSE, serverEnv().COOKIE_KEYS);
  const [owner, key] = signed?.split("|") ?? [];
  const selectedKey = owner === claims.accountId && key ? key : null;
  return { kind: "active", claims, context, resolution: resolveActiveProfile(context.profiles, selectedKey) };
});

/**
 * Whether the entry pages (`/`, `/login`) should send this request on to the person's area. On the app address a
 * session that only holds the super admin profile stays put: /admin lives on the admin address, whose own cookie
 * this session is not, so following it would land on the admin sign-in page.
 */
export async function enterSignedIn(): Promise<boolean> {
  const state = await sessionState();
  if (state.kind !== "active") return false;
  const { profiles } = state.context;
  const adminOnly = profiles.length > 0 && profiles.every((p) => areaOf(p) === "admin");
  return !(adminOnly && (await currentHostKind()) === "app");
}

export interface Actor {
  accountId: string;
  sessionId: string;
  fullName: string;
  email: string;
  profile: Profile;
  profiles: readonly Profile[];
  requestIp: string | null;
  /** D157: set only while a super admin looks at the app as this person (read only). Everything else about the actor is the TARGET's. */
  impersonation?: ImpersonationInfo | undefined;
}

async function currentPath(): Promise<string> {
  return (await headers()).get("x-pathname") ?? "/";
}

/** Signed in (any status except revoked) — for invite, reset and the profile picker. */
export async function requireSession(): Promise<Exclude<SessionState, { kind: "anonymous" } | { kind: "revoked" }>> {
  const state = await sessionState();
  if (state.kind === "anonymous") redirect(`/login?next=${encodeURIComponent(await currentPath())}`);
  if (state.kind === "revoked") redirect("/login?motivo=sessao-encerrada");
  return state;
}

export interface RequireActorOptions {
  /** Only the second-step pages (D120) set this: they must open at aal1 or the admin area would loop. */
  skipAdminMfa?: boolean;
}

/** D120: where a super admin without a second step goes. `/admin/verificacao` sends first-timers on to enrollment. */
export const ADMIN_VERIFICATION_PATH = "/admin/verificacao";
/** D154: the same step for the other areas, once the person turned it on in "Minha conta" (`mfa_required`). */
export const APP_VERIFICATION_PATH = "/verificacao";

/**
 * THE authorization gate for pages, actions and handlers: an active account, a live session and an
 * active profile belonging to one of `areas`. Anything else redirects (fail closed). The super admin
 * area also needs the second step (aal2, read from the verified JWT claims) where D120 requires it.
 */
export async function requireActor(areas: Area | readonly Area[], options: RequireActorOptions = {}): Promise<Actor> {
  const allowed: readonly Area[] = typeof areas === "string" ? [areas] : areas;
  const state = await requireSession();
  // D157: the proxy marks support-mode requests (read-only DB). There, ANY Server Action is refused, whatever its areas
  // ("Minha conta" actions accept every area, the admin's included, and would run as the admin).
  const viewing = (await headers()).get(IMPERSONATING_HEADER) === "1";
  if (viewing && (await headers()).has("next-action")) await refuseSupportModeWrite(state);
  // Outside the admin area, and only inside a marked request, the support-mode cookie turns the actor into the person viewed.
  if (viewing && !allowed.includes("admin")) {
    const viewed = await impersonatedActor(state, allowed);
    if (viewed) return viewed;
  }
  if (state.kind === "suspended") redirect("/acesso-negado?motivo=conta-suspensa");
  if (state.kind === "invited") redirect("/convite");
  const { claims, context, resolution } = state;
  if (resolution.kind === "none") redirect("/escolher-perfil");
  if (resolution.kind === "choose") redirect(`/escolher-perfil?next=${encodeURIComponent(await currentPath())}`);

  const profile = resolution.profile;
  const request = await requestContext();
  if (!allowed.includes(areaOf(profile))) {
    await securityEvents.record({
      kind: "authz.area_denied", severity: "warning", statusCode: 403, actorAccountId: claims.accountId,
      ip: request.ip, userAgent: request.userAgent, path: withoutQuery(await currentPath()), metadata: { area: areaOf(profile) },
    });
    redirect("/acesso-negado");
  }
  if (areaOf(profile) === "admin" && !options.skipAdminMfa && claims.aal !== "aal2") {
    const required = adminMfaRequired({ appEnv: serverEnv().APP_ENV, hostKind: await currentHostKind() });
    if (required) redirect(`${ADMIN_VERIFICATION_PATH}?next=${encodeURIComponent(await currentPath())}`);
  }
  const roles = context.profiles.flatMap((p) => (p.kind === "role" ? [p.role] : []));
  // The second-step pages skip this too: they are where the code is typed. D154: once turned on, every sign-in asks for it.
  if (!options.skipAdminMfa && mfaPolicy.requiresAal2({ roles, mfaRequired: context.account.mfaRequired }) && claims.aal !== "aal2") {
    const base = areaOf(profile) === "admin" ? ADMIN_VERIFICATION_PATH : APP_VERIFICATION_PATH;
    redirect(`${base}?next=${encodeURIComponent(await currentPath())}`);
  }
  return {
    accountId: claims.accountId,
    sessionId: claims.sessionId,
    fullName: context.account.fullName,
    email: context.account.email,
    profile,
    profiles: context.profiles,
    requestIp: request.ip,
  };
}

const checkOnce = cache((adminId: string, sessionId: string, id: string, path: string, ip: string | null) =>
  checkImpersonation({ accountId: adminId, sessionId, requestIp: ip ?? undefined }, id, path),
);

const ENDED_PATH = "/admin/contas?modo-suporte=terminou";

/** D157: a Server Action inside a support-mode request — recorded, then explained. Never returns. */
async function refuseSupportModeWrite(state: Exclude<SessionState, { kind: "anonymous" } | { kind: "revoked" }>): Promise<never> {
  const request = await requestContext();
  await securityEvents.record({
    kind: "support.impersonation_write_blocked", severity: "warning", statusCode: 403, actorAccountId: state.claims.accountId,
    ip: request.ip, userAgent: request.userAgent, path: withoutQuery(await currentPath()), metadata: {},
  });
  redirect("/acesso-negado?motivo=modo-suporte");
}

/** One target load per request: layout, gates, menu, bell, banner and page all ask for the actor. */
const loadTargetOnce = cache((accountId: string) => loadTargetContext(accountId));

/**
 * D157: null when this request is not in support mode (normal flow). In support mode: the window must be live (one check
 * per request and path, which also audits the page), the target must still hold the stored profile, and the page's area
 * must be the profile's. The target's own second step (D154) and terms gate do not apply: the admin passed hers.
 * Server Actions never get here: `requireActor` refuses them first in a support-mode request.
 */
async function impersonatedActor(state: Exclude<SessionState, { kind: "anonymous" } | { kind: "revoked" }>, allowed: readonly Area[]): Promise<Actor | null> {
  const cookie = readImpersonationCookie((await cookies()).get(IMPERSONATION_COOKIE)?.value, serverEnv().COOKIE_KEYS);
  if (!cookie || state.kind !== "active" || cookie.adminAccountId !== state.claims.accountId) return null;
  const { claims, context } = state;
  if (!context.profiles.some((p) => p.kind === "role" && p.role === "super_admin")) return null;

  const request = await requestContext();
  const path = withoutQuery(await currentPath());
  if (claims.aal !== "aal2" && adminMfaRequired({ appEnv: serverEnv().APP_ENV, hostKind: await currentHostKind() })) {
    redirect(`${ADMIN_VERIFICATION_PATH}?next=${encodeURIComponent("/admin/contas")}`);
  }
  const live = await checkOnce(claims.accountId, claims.sessionId, cookie.id, path.slice(0, 200), request.ip);
  if (!live) redirect(ENDED_PATH);
  const target = await loadTargetOnce(live.targetAccountId);
  const profile = target?.profiles.find((p) => profileKey(p) === live.profileKey);
  if (!target || target.account.status !== "active" || !profile) redirect(ENDED_PATH);
  if (!allowed.includes(areaOf(profile))) {
    await securityEvents.record({
      kind: "authz.area_denied", severity: "warning", statusCode: 403, actorAccountId: claims.accountId,
      ip: request.ip, userAgent: request.userAgent, path, metadata: { area: areaOf(profile), modoSuporte: true },
    });
    redirect("/acesso-negado");
  }
  return {
    accountId: target.account.id,
    sessionId: claims.sessionId,
    fullName: target.account.fullName,
    email: target.account.email,
    profile,
    profiles: target.profiles,
    requestIp: request.ip,
    impersonation: {
      id: cookie.id, adminAccountId: claims.accountId, adminName: context.account.fullName, targetName: target.account.fullName,
      expiresAt: live.expiresAt, reason: live.reason,
    },
  };
}
