import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { mfaPolicy, securityEvents } from "@/modules/security";
import type { Area } from "@/shared/domain/access";
import { adminMfaRequired } from "@/shared/config/hosts";
import { verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { serverEnv } from "@/shared/infrastructure/env";
import { currentHostKind } from "@/shared/infrastructure/http/current-host";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { withoutQuery } from "@/shared/kernel/return-path";
import type { AuthClaims, SessionContext } from "../application/ports";
import { areaOf, resolveActiveProfile, type Profile, type ProfileResolution } from "../domain/profiles";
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

export interface Actor {
  accountId: string;
  sessionId: string;
  fullName: string;
  email: string;
  profile: Profile;
  profiles: readonly Profile[];
  requestIp: string | null;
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
