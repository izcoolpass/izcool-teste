// D145 — the member's notification inbox and the school's notice.
// The automatic notices are written by database triggers in the decision's own transaction (20261201000100_notifications.sql).

// Domain
export {
  audienceHint, audienceLabel, BODY_MAX, internalLink, NOTICE_AUDIENCES, NOTICE_WEEKLY_CAP, NOTIFICATIONS_PAGE_SIZE, noticeInput, pageOf, TITLE_MAX,
  type NoticeAudience, type NoticeInput,
} from "./domain/notification";

// Use cases (called by thin Server Action adapters in src/app)
export { markNotificationsRead, previewSchoolNoticeAudience, sendSchoolNotice } from "./application/notifications";
export type { NoticeActor, Viewer } from "./application/ports";

// Reads and wiring
export { listInbox, listSentSchoolNotices, unreadCountSql, type Inbox, type InboxItem, type SentNotice } from "./infrastructure/notification-queries";
export { noticeActor, notificationDeps, viewerOf } from "./infrastructure/wiring";

// UI
export { InboxList } from "./ui/inbox-list";
export { MarkAllReadButton } from "./ui/mark-read-buttons";
export { SchoolNoticeForm } from "./ui/school-notice-form";
export { SentNotices } from "./ui/sent-notices";
