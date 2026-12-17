// Domain
export { activationRatio, ATTENTION, unitAlerts, type UnitAlert } from "./domain/network-health";
export { partnershipState, type PartnershipState } from "./domain/partnership-state";
export { COMPARE_METRICS, compareUnits, NETWORK_PERIODS, networkViewQuery, periodPhrase, REPORT_TIME_ZONE, type CompareMetric, type NetworkPeriod, type NetworkView } from "./domain/network-report";
export { BRAND_PRESETS, brandContrast, VALUE_CAPTURE_MODES, type ValueCaptureMode } from "./domain/settings";
export { schoolOnboarding, type SchoolOnboarding, type SchoolOnboardingFacts } from "./domain/school-onboarding";
export { listSchoolsQuery, NO_NETWORK, PAGE_SIZE, SCHOOL_STATUS_LABEL, SCHOOL_TRANSITIONS, slugify, suggestPrefix, UF, type SchoolStatus } from "./domain/school";

// Use cases
export { changeSchoolStatus, correctCoordinatorEmail, createSchool, resendCoordinatorInvite } from "./application/schools";
export { logoFile, removeSchoolLogo, updateSchoolSettings, uploadSchoolLogo } from "./application/settings";
export { networkReport } from "./application/network-report";
export type { FormOptions, InviteStatus, NetworkSchool, NetworkPartner, NetworkSchoolDetail, NetworkStaffContact, PlatformOverview, TopBenefit, UnitPartner, SchoolDetail, SchoolPage, SchoolRow } from "./application/read-models";

// Reads (RLS-scoped to the viewer) and wiring
export { listSchools, platformOverview, schoolDetail, schoolFormOptions, storeOwners } from "./infrastructure/admin-queries";
export { networkSchoolDetail, networkSchools } from "./infrastructure/network-queries";
export { inviteStatuses } from "./infrastructure/privileged-school-store";
export { schoolSettings, type SchoolSettingsView } from "./infrastructure/settings-store";
export { schoolHome, type SchoolHomeFacts } from "./infrastructure/school-home";
export { networkReportDeps, settingsActor, settingsDeps, tenancyActor, tenancyDeps } from "./infrastructure/wiring";

// UI
export { LogoForm } from "./ui/logo-form";
export { INVITE_LABEL } from "./ui/invite-label";
export { NetworkAttention, UnitAlertList, unitAlertText } from "./ui/network-attention";
export { UnitFacts, UnitMembers, UnitStaffList } from "./ui/network-unit";
export { ChipLinks, networkHref, PeriodLinks, UnitComparison } from "./ui/network-views";
export { NetworkPartnerList, TopBenefitList, UnitPartnerList } from "./ui/network-partners";
export { PrintButton } from "./ui/print-button";
export { SchoolChecklist } from "./ui/school-checklist";
export { SchoolNumbers, SchoolQueues } from "./ui/school-home-cards";
export { SchoolForm } from "./ui/school-form";
export { SettingsForm } from "./ui/settings-form";
export { SchoolStatusBadge, SchoolStatusDialog } from "./ui/school-status-dialog";
export { CoordinatorEmailDialog } from "./ui/coordinator-email-dialog";

// D133 · the super admin edits a school (support edit with a reason and a history)
export { adminEditSchool } from "./application/school-edit";
export type { SchoolEditView } from "./application/edit-ports";
export { schoolEditStore } from "./infrastructure/school-edit-store";
export { schoolEditDeps } from "./infrastructure/wiring";
export { SchoolEditForm } from "./ui/school-edit-form";

// D146 · the super admin creates and manages networks and their administrators
export { addManager, addNetworkAdmin, correctNetworkAdminEmail, createNetwork, removeNetworkAdmin, renameNetwork, resendNetworkAdminInvite } from "./application/networks";
export type { NetworkAdminDetail, NetworkAdminRow, NetworkRow } from "./application/read-models";
export { NETWORK_STATUS_LABEL } from "./domain/network";
export { listNetworks, networkAdminDetail } from "./infrastructure/network-admin-queries";
export { networkDeps } from "./infrastructure/wiring";

// D165 · a second person in charge of an institution or a store
export { AddManagerDialog } from "./ui/network-dialogs";
export { StoreOwnersCard } from "./ui/store-owners-card";
export { NetworkAdminsCard } from "./ui/network-admins-card";
export { RenameNetworkDialog } from "./ui/network-dialogs";
export { NetworkForm } from "./ui/network-form";
export { NetworkStatusBadge } from "./ui/network-status-badge";

// D175 · a person with an active account accepts a role at /convites before holding it
export { acceptRoleInvitation, declineRoleInvitation, resendRoleInvitation, revokeInvite } from "./application/role-invitations";
export type { MyRoleInvitation, PendingRoleInvitation } from "./application/role-invitation-ports";
export { ROLE_INVITATION_LABEL, type InvitationRole, type InvitationScope } from "./domain/role-invitation";
export { myRoleInvitations, pendingRoleInvitations } from "./infrastructure/role-invitation-queries";
export { inviteToRoleSql, viaInvitation } from "./infrastructure/role-invitation-sql";
export { roleInvitationDeps } from "./infrastructure/wiring";
export { CancelInviteDialog } from "./ui/network-dialogs";
export { PendingInvitations } from "./ui/pending-invitations";

// D181 · more about networks for the super admin, and notices a network administrator can switch on and off
export type { NetworkHealth, NetworkOverviewRow, NetworkUnitHealth } from "./application/read-models";
export { networkFigures, unitHasProblem } from "./domain/network-health";
export { toNetworkChangeEntry, type NetworkChange } from "./domain/network-changes";
export { listNetworkOverview, networkChanges, networkHealth, unitHealthRows } from "./infrastructure/network-overview-queries";
export { notifyNetworkCapacity } from "./infrastructure/privileged-network-notices";
export { networkNoticePrefs } from "./infrastructure/network-notice-prefs-store";
export { networkNoticeActor, networkNoticeDeps } from "./infrastructure/wiring";
export { saveNetworkNoticePrefs } from "./application/network-notice-prefs";
export { ALL_NOTICES_ON, type NetworkNoticePrefs } from "./domain/network-notice-prefs";
export { AdminsCell, MembersCell, ProblemsCell } from "./ui/network-overview-cells";
export { NetworkStats, NetworkUnitsCard } from "./ui/network-overview-cards";
export { NetworkNoticePrefsCard } from "./ui/network-notice-prefs-card";
