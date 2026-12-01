import type { RateLimiter } from "@/modules/security";
import type { PlatformAudience, PlatformNoticeInput, PushSettingsInput, SchoolPushCapInput } from "../domain/platform";
import type { Viewer } from "./ports";

export interface AudienceReach {
  accounts: number;
  devices: number;
}

export type PlatformSendOutcome = { status: "ok"; recipients: number; pushQueued: number } | { status: "empty" };

/** Every call runs as the super admin's own session: each SQL function guards `app.is_super_admin()` and writes its own audit row in the same transaction. */
export interface PlatformNoticeStore {
  audience(viewer: Viewer, audience: PlatformAudience): Promise<AudienceReach>;
  send(viewer: Viewer, input: PlatformNoticeInput): Promise<PlatformSendOutcome>;
  setPushSettings(viewer: Viewer, input: PushSettingsInput): Promise<void>;
  setSchoolPushCap(viewer: Viewer, input: SchoolPushCapInput): Promise<void>;
}

export interface PlatformNoticeDeps {
  store: PlatformNoticeStore;
  limiter: RateLimiter;
}
