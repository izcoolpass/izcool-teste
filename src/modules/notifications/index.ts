// D145 — the member's notification inbox and the school's notice.
// The automatic notices are written by database triggers in the decision's own transaction (20261201000100_notifications.sql).

// Domain
export {
  audienceHint, audienceLabel, BODY_MAX, internalLink, NOTICE_AUDIENCES, NOTICE_WEEKLY_CAP, NOTIFICATIONS_PAGE_SIZE, noticeInput, pageOf, TITLE_MAX,
  type InboxScope, type NoticeAudience, type NoticeInput,
} from "./domain/notification";

// Use cases (called by thin Server Action adapters in src/app)
export { markNotificationsRead, previewSchoolNoticeAudience, sendSchoolNotice } from "./application/notifications";
export type { NoticeActor, Viewer } from "./application/ports";

// Reads and wiring
export { listInbox, listSentSchoolNotices, unreadCountSql, type Inbox, type InboxItem, type SentNotice } from "./infrastructure/notification-queries";
export { unreadNotificationCount } from "./infrastructure/unread-count";
export { inboxScopeOf, noticeActor, notificationDeps, platformNoticeDeps, viewerOf } from "./infrastructure/wiring";

// UI
export { InboxList } from "./ui/inbox-list";
export { MarkAllReadButton } from "./ui/mark-read-buttons";
export { SchoolNoticeForm } from "./ui/school-notice-form";
export { SentNotices } from "./ui/sent-notices";

// D150 — Web Push: the member's devices, the sender and the daily queue of the automatic offers
export { removePushSubscription, savePushSubscription, type PushRun } from "./application/push";
export { isPushServiceEndpoint, pushPayload, pushSubscriptionInput, type PushSubscriptionInput } from "./domain/push";
export { deliverPendingPush, pushSubscriptionDeps, queueAutomaticOfferPushes } from "./infrastructure/push-jobs";
export { promotionsEnabled } from "./infrastructure/push-session-store";
export { vapidPublicKey } from "./infrastructure/web-push-sender";
export { PushToggle } from "./ui/push-toggle";

// D155 — the super admin's notices and push controls, delivery numbers, signed displayed/clicked signal
export {
  PAUSABLE_SOURCE_LABEL, PAUSABLE_SOURCES, PLATFORM_KINDS, PLATFORM_ROLE_LABEL, PLATFORM_ROLES, PLATFORM_SCOPES,
  type PausableSource, type PlatformAudience, type PlatformRole, type PlatformScope,
} from "./domain/platform";
export { previewPlatformNotice, saveSchoolPushCap, savePlatformPushSettings, sendPlatformNotice, type PlatformNoticeRaw } from "./application/platform";
export type { AudienceReach } from "./application/platform-ports";
export { platformPushSettings, recentSends, schoolPushControl, type PlatformPushSettings, type SchoolPushControl, type SendRow } from "./infrastructure/privileged-platform-reads";
export { recordPushSignal } from "./infrastructure/push-jobs";
export { PlatformNoticeForm, type AudienceOptions } from "./ui/platform-notice-form";
export { PushControls } from "./ui/push-controls";
export { SchoolPushCapForm } from "./ui/school-push-cap-form";
export { SendsTable } from "./ui/sends-table";
