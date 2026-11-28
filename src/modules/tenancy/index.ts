// Domain
export { activationRatio, ATTENTION, unitAlerts, type UnitAlert } from "./domain/network-health";
export { partnershipState, type PartnershipState } from "./domain/partnership-state";
export { COMPARE_METRICS, compareUnits, NETWORK_PERIODS, networkViewQuery, periodPhrase, REPORT_TIME_ZONE, type CompareMetric, type NetworkPeriod, type NetworkView } from "./domain/network-report";
export { BRAND_PRESETS, brandContrast, VALUE_CAPTURE_MODES, type ValueCaptureMode } from "./domain/settings";
export { schoolOnboarding, type SchoolOnboarding, type SchoolOnboardingFacts } from "./domain/school-onboarding";
export { listSchoolsQuery, PAGE_SIZE, SCHOOL_STATUS_LABEL, SCHOOL_TRANSITIONS, slugify, suggestPrefix, UF, type SchoolStatus } from "./domain/school";

// Use cases
export { changeSchoolStatus, correctCoordinatorEmail, createSchool, resendCoordinatorInvite } from "./application/schools";
export { logoFile, removeSchoolLogo, updateSchoolSettings, uploadSchoolLogo } from "./application/settings";
export { networkReport } from "./application/network-report";
export type { FormOptions, InviteStatus, NetworkSchool, NetworkPartner, NetworkSchoolDetail, NetworkStaffContact, PlatformOverview, TopBenefit, UnitPartner, SchoolDetail, SchoolPage, SchoolRow } from "./application/read-models";

// Reads (RLS-scoped to the viewer) and wiring
export { listSchools, platformOverview, schoolDetail, schoolFormOptions } from "./infrastructure/admin-queries";
export { networkSchoolDetail, networkSchools } from "./infrastructure/network-queries";
export { inviteStatuses } from "./infrastructure/privileged-school-store";
export { schoolSettings, type SchoolSettingsView } from "./infrastructure/settings-store";
export { schoolHome, type SchoolHomeFacts } from "./infrastructure/school-home";
export { networkReportDeps, settingsActor, settingsDeps, tenancyActor, tenancyDeps } from "./infrastructure/wiring";

// UI
export { LogoForm } from "./ui/logo-form";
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
