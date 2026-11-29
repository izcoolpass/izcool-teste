// D144 — dependents: the holder asks, the school or the RH decides.

// Domain
export {
  canMove, DEPENDENT_RELATIONSHIPS, DEPENDENT_STATUS_LABEL, DEPENDENT_STATUSES, isAdultOn, MAX_SLOTS, pickSlot, RELATIONSHIP_LABEL, relationshipText, requestDependentInput, slotViews,
  type DependentRelationship, type DependentStatus, type SlotState, type SlotView,
} from "./domain/dependent";

// Use cases (called by thin Server Action adapters in src/app)
export { decideDependent, inviteDependentAccess, reactivateDependent, removeDependentAsStaff, removeOwnDependent, requestDependent } from "./application/dependents";
export { setDependentsEnabled } from "./application/enable";
export type { HolderActor, OwnDependent, OwnDependentsView, PendingDependent, PlatformActor, StaffActor } from "./application/ports";

// Reads and wiring
export { dependentBond, listHolderDependents, type DependentBond, type HolderDependent, type HolderDependents } from "./infrastructure/dependent-detail-queries";
export { dependentsEnabledOf, listApprovedDependents, listOwnDependents, listPendingDependents, type ApprovedDependent } from "./infrastructure/dependent-queries";

// UI
export { DependentBondCard } from "./ui/dependent-bond-card";
export { DependentStatusBadge } from "./ui/dependent-status-badge";
export { HolderDependentsCard } from "./ui/holder-dependents-card";
export { DependentReview } from "./ui/dependent-review";
export { DependentsSwitch } from "./ui/dependents-switch";
export { OwnDependents } from "./ui/own-dependents";
export { RemoveDependentButton } from "./ui/remove-dependent-button";
export { SchoolDependents } from "./ui/school-dependents";
export { dependentDeps, enableDeps, holderActor, platformActor as dependentsPlatformActor, staffActor as dependentsStaffActor } from "./infrastructure/wiring";
