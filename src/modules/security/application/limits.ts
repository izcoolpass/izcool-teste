import type { RateRule } from "./ports";

const MIN = 60;
const HOUR = 60 * MIN;

/** Security thresholds (Blueprint §2.3, D-conflict resolutions in plan §4). One table, one place. */
export const RATE_LIMITS = {
  // Login (D98). Keys are the ACCOUNT (the identifier resolved to its email), so email and CPF share
  // one budget. The strict bucket is per account AND client IP: a stranger exhausts only their own
  // budget, never the owner's. The per-account ceiling is looser and counts only attempts that got
  // past the strict buckets, so one IP adds at most 8 to it per window (lockout needs many IPs).
  loginAccountIp: { bucket: "login.account_ip", limit: 8, windowSeconds: 15 * MIN },
  loginAccount: { bucket: "login.account", limit: 60, windowSeconds: 15 * MIN },
  loginIp: { bucket: "login.ip", limit: 120, windowSeconds: 15 * MIN },
  // Recovery (D98): per account (email and CPF share it) and per IP; the global ceiling counts only
  // emails actually sent, so the project-wide Auth email quota cannot be drained (M7).
  recoveryAccount: { bucket: "recovery.account", limit: 3, windowSeconds: HOUR },
  recoveryIp: { bucket: "recovery.ip", limit: 20, windowSeconds: HOUR },
  recoveryGlobal: { bucket: "recovery.global", limit: 200, windowSeconds: HOUR },
  activationCpf: { bucket: "activation.cpf", limit: 5, windowSeconds: HOUR },
  activationIp: { bucket: "activation.ip", limit: 10, windowSeconds: 15 * MIN },
  confirmIp: { bucket: "confirm.ip", limit: 30, windowSeconds: 15 * MIN },
  passwordChangeAccount: { bucket: "password_change.account", limit: 5, windowSeconds: 15 * MIN },
  // Login e-mail change (D115): each request sends a confirmation mail and tries the current password.
  emailChangeAccount: { bucket: "email_change.account", limit: 3, windowSeconds: HOUR },
  emailChangeAccountDaily: { bucket: "email_change.account_daily", limit: 5, windowSeconds: 24 * HOUR },
  // Own name and phone on the account page (D106): a form, so it is paced.
  accountProfileAccount: { bucket: "account_profile.account", limit: 20, windowSeconds: 15 * MIN },
  // The store owner cancelling uses from "Histórico" (D147).
  ownerCancelAccount: { bucket: "owner_cancel.account", limit: 60, windowSeconds: HOUR },
  // Deleting one's own account (D148): each code request sends a mail; the code has 5 tries in the DB too.
  accountDeletionCode: { bucket: "account_deletion_code.account", limit: 3, windowSeconds: HOUR },
  accountDeletionConfirm: { bucket: "account_deletion_confirm.account", limit: 10, windowSeconds: HOUR },
  // Accepting or declining a role invitation (D175): both write and both tell whether an id exists.
  roleInvitationAccount: { bucket: "role_invitation.account", limit: 20, windowSeconds: 15 * MIN },
  inviteAcceptAccount: { bucket: "invite_accept.account", limit: 10, windowSeconds: 15 * MIN },

  // School registry (E3). Per account AND per school: the school ceiling also bounds several
  // compromised staff accounts acting together.
  memberWriteAccount: { bucket: "member_write.account", limit: 60, windowSeconds: 15 * MIN },
  memberWriteSchool: { bucket: "member_write.school", limit: 600, windowSeconds: HOUR },
  // Guardian links (D134): each add or resend may send an e-mail.
  guardianWriteAccount: { bucket: "guardian_write.account", limit: 30, windowSeconds: HOUR },
  guardianWriteSchool: { bucket: "guardian_write.school", limit: 200, windowSeconds: HOUR },
  // Dependents (D144): a request by the holder, and decisions or removals by the school staff or the holder; each may send an e-mail.
  dependentRequestAccount: { bucket: "dependent_request.account", limit: 10, windowSeconds: HOUR },
  dependentRequestSchool: { bucket: "dependent_request.school", limit: 200, windowSeconds: HOUR },
  dependentWriteAccount: { bucket: "dependent_write.account", limit: 60, windowSeconds: HOUR },
  dependentWriteSchool: { bucket: "dependent_write.school", limit: 300, windowSeconds: HOUR },
  // Notifications (D145): marking read is cheap; a school notice reaches every family, so its counts are tight (the DB caps 3 a week).
  notificationReadAccount: { bucket: "notification_read.account", limit: 200, windowSeconds: HOUR },
  schoolNoticePreviewAccount: { bucket: "school_notice_preview.account", limit: 60, windowSeconds: HOUR }, // own bucket: previewing never spends the send budget
  schoolNoticeAccount: { bucket: "school_notice.account", limit: 20, windowSeconds: HOUR },
  schoolNoticeSchool: { bucket: "school_notice.school", limit: 40, windowSeconds: HOUR },
  // Web Push (D150): turning the phone alerts on or off, per account.
  pushSubscriptionAccount: { bucket: "push_subscription.account", limit: 30, windowSeconds: HOUR },
  // Platform notices (D155): the super admin's sends reach every account, so they are tight; the preview has its own bucket.
  platformNoticeAdmin: { bucket: "platform_notice.admin", limit: 10, windowSeconds: HOUR },
  platformNoticePreviewAdmin: { bucket: "platform_notice_preview.admin", limit: 120, windowSeconds: HOUR },
  platformPushSettingsAdmin: { bucket: "platform_push_settings.admin", limit: 60, windowSeconds: HOUR },
  // The service worker's "displayed"/"clicked" signal (D155): public, per client IP; two per notice and a few notices a day fit.
  pushSignalIp: { bucket: "push_signal.ip", limit: 120, windowSeconds: HOUR },
  // "Enviar ao suporte" on an error (D164): per account, or per IP before the login.
  errorReport: { bucket: "error_report.actor", limit: 10, windowSeconds: HOUR },
  // "Sou responsável por um aluno" (D136): every well-formed attempt counts, matched or not, so the form cannot
  // be used to guess card codes and birth dates. Both buckets are spent on each attempt; both fail closed.
  guardianClaimHour: { bucket: "guardian_claim.account_hour", limit: 5, windowSeconds: HOUR },
  guardianClaimDay: { bucket: "guardian_claim.account_day", limit: 10, windowSeconds: 24 * HOUR },
  guardianRequestCancelAccount: { bucket: "guardian_request_cancel.account", limit: 20, windowSeconds: HOUR },
  // "Does this CPF exist here?" answers (a create refused for a taken CPF, a full-CPF search).
  // Past the budget the answer is withheld, so the registry cannot be used as a CPF oracle.
  cpfProbeAccount: { bucket: "cpf_probe.account", limit: 30, windowSeconds: 15 * MIN },
  cpfProbeSchool: { bucket: "cpf_probe.school", limit: 300, windowSeconds: HOUR },
  // Full CPF reveal: audited, and fails closed.
  cpfRevealAccount: { bucket: "cpf_reveal.account", limit: 20, windowSeconds: HOUR },
  cpfRevealSchool: { bucket: "cpf_reveal.school", limit: 200, windowSeconds: HOUR },
  // Login e-mail reveal (D176): same budget, own buckets.
  emailRevealAccount: { bucket: "email_reveal.account", limit: 20, windowSeconds: HOUR },
  emailRevealSchool: { bucket: "email_reveal.school", limit: 200, windowSeconds: HOUR },
  // CSV import (US3.3): each apply can touch thousands of rows.
  memberImportAccount: { bucket: "member_import.account", limit: 20, windowSeconds: HOUR },
  memberImportSchool: { bucket: "member_import.school", limit: 60, windowSeconds: HOUR },
  // Correction requests by the member (US3.4); the DB also caps them at 5 pending per card.
  changeRequestAccount: { bucket: "change_request.account", limit: 10, windowSeconds: HOUR },
  changeRequestSchool: { bucket: "change_request.school", limit: 300, windowSeconds: HOUR },
  // Activation code batches (US3.5): each batch can replace up to 500 printed codes.
  codeIssueAccount: { bucket: "code_issue.account", limit: 10, windowSeconds: HOUR },
  codeIssueSchool: { bucket: "code_issue.school", limit: 30, windowSeconds: HOUR },
  // Member photos (US4.2, D89): each upload is decoded and re-encoded on the server.
  photoUploadAccount: { bucket: "photo_upload.account", limit: 10, windowSeconds: HOUR },
  photoUploadSchool: { bucket: "photo_upload.school", limit: 1000, windowSeconds: HOUR },
  photoSubmitAccount: { bucket: "photo_submit.account", limit: 20, windowSeconds: HOUR },
  photoSubmitSchool: { bucket: "photo_submit.school", limit: 1000, windowSeconds: HOUR },
  // Photo files (D90): a moderation page shows up to 48; the browser keeps what it already loaded.
  photoViewAccount: { bucket: "photo_view.account", limit: 600, windowSeconds: 15 * MIN },
  // School configuration (D91): saves and logo uploads by the coordination; logo files per viewer.
  schoolSettingsAccount: { bucket: "school_settings.account", limit: 30, windowSeconds: 15 * MIN },
  logoViewAccount: { bucket: "logo_view.account", limit: 300, windowSeconds: 15 * MIN },
  // Network report download (D94): one aggregate query per file.
  networkReportAccount: { bucket: "network_report.account", limit: 30, windowSeconds: 15 * MIN },
  // Store history spreadsheet (US9.2): up to 5,000 rows per file, so downloads are paced.
  historyExportAccount: { bucket: "history_export.account", limit: 10, windowSeconds: 5 * MIN },
  // Erasure by the super admin (D100): one card, or one retention run of up to 100 cards.
  erasureAccount: { bucket: "erasure.account", limit: 30, windowSeconds: HOUR },
  // Support tools of the super admin (D117): every action (password link, e-mail change, suspension...), per admin.
  supportActionAdmin: { bucket: "support_action.admin", limit: 30, windowSeconds: HOUR },
  // The admin's own password typed on those actions: every check counts (5 per quarter of an hour,
  // fails closed), and a second bucket counts only the wrong ones: the third inside the window is critical.
  supportReauthAdmin: { bucket: "support_reauth.admin", limit: 5, windowSeconds: 15 * MIN },
  supportReauthMissAdmin: { bucket: "support_reauth_miss.admin", limit: 2, windowSeconds: 15 * MIN },
  // Two-step verification of the super admin (D120): the TOTP code, a recovery code and "new codes"
  // share one budget per admin (5 per quarter of an hour, fails closed); the sixth try is critical.
  mfaVerifyAccount: { bucket: "mfa_verify.account", limit: 5, windowSeconds: 15 * MIN },
  // Only WRONG codes count here, over a day: slow guessing below the 15-minute budget still ends in a critical lock.
  mfaMissAccount: { bucket: "mfa_miss.account", limit: 10, windowSeconds: 24 * HOUR },
  mfaEnrollAccount: { bucket: "mfa_enroll.account", limit: 10, windowSeconds: HOUR },
  // Partner network (D102): the store owner's own writes (profile, locations, attendants, PINs), a
  // school inviting stores (each invite may create an account and queue an email), and the logo file.
  partnerWriteAccount: { bucket: "partner_write.account", limit: 60, windowSeconds: 15 * MIN },
  partnerInviteAccount: { bucket: "partner_invite.account", limit: 20, windowSeconds: HOUR },
  partnerInviteSchool: { bucket: "partner_invite.school", limit: 60, windowSeconds: HOUR },
  partnershipChangeAccount: { bucket: "partnership_change.account", limit: 30, windowSeconds: 15 * MIN },
  partnerLogoViewAccount: { bucket: "partner_logo_view.account", limit: 600, windowSeconds: 15 * MIN },
  // Offers (D103): the store creating and editing its offers and the school moderating them.
  offerWriteAccount: { bucket: "offer_write.account", limit: 60, windowSeconds: 15 * MIN },
  offerWritePartner: { bucket: "offer_write.partner", limit: 300, windowSeconds: HOUR },
  offerReviewAccount: { bucket: "offer_review.account", limit: 120, windowSeconds: 15 * MIN },
  offerReviewSchool: { bucket: "offer_review.school", limit: 600, windowSeconds: HOUR },
  // Counter (D104). PIN entry counts only WRONG PINs (the limiter is read first, spent on a miss): ten
  // wrong ones in a quarter of an hour per store lock the counter and cap a guess at ten tries, while
  // attendants swapping the tablet with the right PIN spend nothing. The lookup limits (120 an hour,
  // 5 misses in 15 minutes per attendant) live in the database next to the attempts log.
  counterPinPartner: { bucket: "counter_pin.partner", limit: 10, windowSeconds: 15 * MIN },
  counterPinAccount: { bucket: "counter_pin.account", limit: 20, windowSeconds: 15 * MIN },
  // Link counter (D139). A wrong PERSONAL CODE counts per client IP (5), per device (when its cookie is valid) and per link
  // (30: the link is the store, so this is only the ceiling against many IPs). The PIN on a released device counts ONLY per
  // device and EVERY attempt, right or wrong, in one atomic hit before the PIN is read; the lock bucket (1 per window)
  // lets the attempt that crosses the limit raise the one critical alert of the window.
  counterCodeLink: { bucket: "counter_code.link", limit: 30, windowSeconds: 15 * MIN },
  counterCodeIp: { bucket: "counter_code.ip", limit: 5, windowSeconds: 15 * MIN },
  counterCodeDevice: { bucket: "counter_code.device", limit: 5, windowSeconds: 15 * MIN },
  counterPinDevice: { bucket: "counter_pin.device", limit: 20, windowSeconds: 15 * MIN },
  counterPinLockDevice: { bucket: "counter_pin_lock.device", limit: 1, windowSeconds: 15 * MIN },
  counterWriteStaff: { bucket: "counter_write.staff", limit: 120, windowSeconds: HOUR },
  // Offline counter (D156): the list for a device (refreshed hourly, plus page loads) and the sync of its pending uses.
  offlineSnapshotDevice: { bucket: "offline_snapshot.device", limit: 30, windowSeconds: HOUR },
  offlineSyncDevice: { bucket: "offline_sync.device", limit: 20, windowSeconds: HOUR },
} as const satisfies Record<string, RateRule>;

/** "5 minutos", "1 hora e 10 minutos" — the wait shown to the user. */
export function formatWait(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = hours === 1 ? "1 hora" : `${hours} horas`;
  return rest === 0 ? h : `${h} e ${rest === 1 ? "1 minuto" : `${rest} minutos`}`;
}
