import type { RateLimiter } from "@/modules/security";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { InboxScope, NoticeAudience } from "../domain/notification";

/** The signed-in account; `inbox` narrows "mark all" to what the active profile sees. */
export interface Viewer {
  accountId: string;
  requestIp?: string | null;
  inbox?: InboxScope;
}

/** Coordination (RH) writes; secretaria only reads. `schoolId` comes from the active profile, never from input. */
export interface NoticeActor extends Viewer {
  schoolId: string | null;
  canWrite: boolean;
  clientKind?: ClientKind | null;
}

export type SendOutcome = { status: "ok"; recipients: number; pushQueued: number } | { status: "cap" } | { status: "push_cap" } | { status: "empty" };

export interface NotificationStore {
  /** Marks this account's own unread notices (one id, or all the viewer's inbox shows when `id` is null); returns how many changed. */
  markRead(viewer: Viewer, id: string | null): Promise<number>;
  audienceCount(actor: Viewer, schoolId: string, audience: NoticeAudience): Promise<number>;
  send(actor: Viewer, schoolId: string, notice: { title: string; body: string; audience: NoticeAudience; push: boolean }): Promise<SendOutcome>;
}

export interface NotificationDeps {
  store: NotificationStore;
  limiter: RateLimiter;
}
