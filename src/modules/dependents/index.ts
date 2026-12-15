// D144 — dependents: the holder asks, the school or the RH decides.

// Domain
export {
  canMove, DEPENDENT_RELATIONSHIPS, DEPENDENT_STATUS_LABEL, DEPENDENT_STATUSES, isAdultOn, MAX_SLOTS, pickSlot, RELATIONSHIP_LABEL, relationshipText, requestDependentInput, slotViews,
  type DependentRelationship, type DependentStatus, type SlotState, type SlotView,
} from "./domain/dependent";

// Use cases (called by thin Server Action adapters in src/app)
export { decideDependent, inviteDependentAccess, reactivateDependent, removeDependentAsPlatform, removeDependentAsStaff, removeOwnDependent, requestDependent } from "./application/dependents";
export { setDependentsEnabled } from "./application/enable";
export { decideSlotRelease, requestSlotRelease, setSlotRequestsEnabled } from "./application/slot-requests";
export type { HolderActor, OwnDependent, OwnDependentsView, PendingDependent, PlatformActor, SlotDecider, StaffActor } from "./application/ports";
export { HISTORY_EVENT_LABEL, type DependentActorRole, type DependentHistoryEvent } from "./domain/notices";
export { historyPageInput, type SlotRequestEligibility } from "./domain/slot-request";

// Reads and wiring
export { dependentBond, listHolderDependents, type DependentBond, type HolderDependent, type HolderDependents } from "./infrastructure/dependent-detail-queries";
export { dependentsEnabledOf, listApprovedDependents, listOwnDependents, listPendingDependents, type ApprovedDependent } from "./infrastructure/dependent-queries";
export { listDependentHistory, listPendingSlotReleases, slotRequestsEnabledOf, type DependentHistoryPage, type DependentHistoryRow, type PendingSlotRelease } from "./infrastructure/history-queries";
export { listOwnSlotReleases, type OwnSlotRelease } from "./infrastructure/privileged-dependent-store";

// UI
export { DependentBondCard } from "./ui/dependent-bond-card";
export { DependentHistory } from "./ui/dependent-history";
export { DependentStatusBadge } from "./ui/dependent-status-badge";
export { HolderDependentsCard } from "./ui/holder-dependents-card";
export { DependentReview } from "./ui/dependent-review";
export { DependentsSwitch } from "./ui/dependents-switch";
export { OwnDependents } from "./ui/own-dependents";
export { RemoveDependentButton } from "./ui/remove-dependent-button";
export { ApprovedDependents, PendingDependents } from "./ui/school-dependents";
export { SlotReleaseQueue } from "./ui/slot-release-queue";
export { SlotRequestsSwitch } from "./ui/slot-requests-switch";
export { dependentDeps, enableDeps, holderActor, platformActor as dependentsPlatformActor, slotDeciderActor, slotRequestDeps, staffActor as dependentsStaffActor } from "./infrastructure/wiring";
