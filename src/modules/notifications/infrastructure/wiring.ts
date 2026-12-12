import "server-only";
import type { Actor } from "@/modules/identity";
import { rateLimiter } from "@/modules/security";
import { inboxScope, type InboxScope } from "../domain/notification";
import type { PlatformNoticeDeps } from "../application/platform-ports";
import type { NoticeActor, NotificationDeps, Viewer } from "../application/ports";
import { notificationStore } from "./notification-store";
import { platformNoticeStore } from "./platform-store";

export function notificationDeps(): NotificationDeps {
  return { store: notificationStore, limiter: rateLimiter };
}

export function platformNoticeDeps(): PlatformNoticeDeps {
  return { store: platformNoticeStore, limiter: rateLimiter };
}

export function viewerOf(actor: Actor): Viewer {
  return { accountId: actor.accountId, requestIp: actor.requestIp, inbox: inboxScopeOf(actor) };
}

/** The notices the actor's ACTIVE profile sees (inbox, bell, "Marcar todas como lidas"). */
export function inboxScopeOf(actor: Actor): InboxScope {
  return inboxScope(actor.accountId, actor.profile);
}

/** Coordination (RH) writes; secretaria reads. Any other profile has no school here and every use case refuses it. */
export function noticeActor(actor: Actor): NoticeActor {
  const p = actor.profile;
  const staff = p.kind === "role" && (p.role === "school_admin" || p.role === "school_staff");
  return {
    accountId: actor.accountId, requestIp: actor.requestIp, schoolId: staff ? p.schoolId : null,
    canWrite: p.kind === "role" && p.role === "school_admin", clientKind: p.clientKind,
  };
}
