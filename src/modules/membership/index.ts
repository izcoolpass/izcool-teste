// Domain
export { suggestedStudentValidity } from "./domain/member";
export { ADMIN_PAGE_SIZES, adminMembersQuery, institutionMembersQuery, MEMBER_KINDS, MEMBER_STATUSES, PAGE_SIZE as MEMBERS_PAGE_SIZE, REGISTRABLE_KINDS, STATUSES_BY_KIND, type MemberKind, type MemberStatus, type RegistrableKind } from "./domain/member";
export { CHANGE_FIELD_LABEL, type ChangeField } from "./domain/change-request";
export { photoQueueQuery, REJECTION_LABEL, REJECTION_TIP, type RejectionReason } from "./domain/photo";
export { JUSTIFICATION_MAX, KIND_LABEL as ERASURE_KIND_LABEL, RETENTION_BATCH, RETENTION_MONTHS } from "./domain/erasure";

// Use cases
export { changeMemberStatus, createMember } from "./application/members";
export { adminEditMember, editMember } from "./application/member-edit";
export { authorizeCpfSearch, revealMemberCpf, revealMemberEmail, revealRequestedCpf } from "./application/cpf-access";
export { applyImport, previewImport, type ImportSummary } from "./application/imports";
export { issueActivationCodes, type CodeBatch } from "./application/activation-codes";
export { requestChange, reviewChangeRequest } from "./application/change-requests";
export { cancelPhotoDraft, photoFile, reviewPhoto, submitPhoto, uploadPhoto } from "./application/photos";
export { eraseMember, retentionCandidates, runRetention, type ErasureReport, type RetentionReport } from "./application/erasure";
export type { RetentionCandidate, RetentionList } from "./application/ports";
export { accountDeletionBlocker, confirmAccountDeletion, requestAccountDeletionCode } from "./application/account-deletion";
export { IMPORT_TEMPLATE } from "./domain/csv";
export type { DependentMemberDetail, MemberCardView, MemberDetail, MemberPage, MemberRow, OwnPhotos, PhotoState, QueuedPhoto } from "./application/read-models";
export type { CardState } from "./domain/card";
export type { AdminMemberPage, AdminMemberRow } from "./application/read-models";
export { LOCKED_MESSAGE as MEMBER_LOCKED_MESSAGE, type MemberEditEntry } from "./domain/member-edit";

export { usesLabel, type MemberUsage } from "./domain/usage";
export { memberUsage } from "./infrastructure/member-usage";
export { MemberUsageCard } from "./ui/member-usage-card";

// Reads (RLS-scoped to the viewer and filtered by the viewer's school) and wiring
export { dependentMemberDetail, listMembers, memberDetail, recentImports, type ImportJobRow } from "./infrastructure/member-queries";
export { adminSchoolMembers } from "./infrastructure/admin-member-queries";
export { codeCandidates, ownChangeRequests, pendingChangeRequests, type OwnChangeRequest, type PendingChangeRequest } from "./infrastructure/request-queries";
export { activationUrl, editHistory, erasureActor, erasureDeps, memberEditDeps, memberSelf, membershipActor, membershipDeps, photoViewer, platformActor } from "./infrastructure/wiring";
// D144: the dependents module seals and masks the CPF with the same protector
export { cpfProtector, maskedCpfOf } from "./infrastructure/cpf-crypto";
export { runRetentionJob } from "./infrastructure/retention-job";
export { ownPhotos, photoQueue, QUEUE_PAGE_SIZE } from "./infrastructure/photo-queries";
export { memberCard } from "./infrastructure/card-queries";
export { memberPendingWork, schoolPendingWork, type MemberPendingWork, type SchoolPendingWork } from "./infrastructure/pending-work";
export { CPF_SEARCH_MARKER, readCpfSearch, stashCpfSearch } from "./infrastructure/cpf-search-cookie";
export { discardHouseholdDrafts, purgePhotoFiles } from "./infrastructure/privileged-photo-files";

// UI
export { ActivationCodeForm, type CodeBatchState } from "./ui/activation-code-form";
export { ChangeRequestForm } from "./ui/change-request-form";
export { ChangeRequestReview } from "./ui/change-request-review";
export { CHANGE_REQUEST_STATUS_LABEL, ChangeRequestStatusBadge } from "./ui/change-request-status";
export { CardNotice } from "./ui/card-notice";
export { missingLinkData } from "./domain/missing-data";
export { IncompleteDataTag } from "./ui/incomplete-data-tag";
export { CpfReveal, EmailReveal } from "./ui/cpf-reveal";
export { ErasureRequestForm } from "./ui/erasure-request-form";
export { DeleteAccount } from "./ui/delete-account";
export { accountDeletionDeps } from "./infrastructure/privileged-account-deletion";
export { RetentionRun } from "./ui/retention-run";
export { OwnPhotoStatus } from "./ui/own-photo-status";
export { PhotoFrame } from "./ui/photo-frame";
export { PhotoGuide } from "./ui/photo-guide";
export { PhotoReview } from "./ui/photo-review";
export { PhotoUploader } from "./ui/photo-uploader";
export { SavedCardEraser, SavedCardWriter } from "./ui/saved-card";
export { ImportWizard, type ImportState } from "./ui/import-wizard";
export { MemberForm } from "./ui/member-form";
export { MemberEditForm, type MemberEditFormValues } from "./ui/member-edit-form";
export { memberEditValues } from "./ui/member-edit-values";
export { MemberEditHistoryCard } from "./ui/member-edit-history";
export { MEMBER_STATUS_LABEL, MemberStatusBadge, MemberStatusDialog } from "./ui/member-status";
export { accountClosureStatus, requestAccountClosure, withdrawAccountClosure, type ClosureStatus, type RawClosureRequest } from "./application/account-closure";
export { closureRoleLines } from "./domain/account-closure";
export { accountClosureDeps } from "./infrastructure/privileged-account-closure";
export { ACCESS_FILTER_LABEL, ACCESS_FILTERS, MEMBER_SORT_KEYS, PHOTO_FILTER_LABEL, PHOTO_FILTERS, SORT_DIRECTIONS, type AccessFilter, type MemberSortKey, type PhotoFilter } from "./domain/member";
export { AccountClosure } from "./ui/account-closure";
