// Domain
export { firstName, GUARDIAN_LIMIT, maskEmail, planLink, RELATIONSHIP_LABEL, RELATIONSHIPS, type AcceptedPlan, type GuardianRelationship, type KnownAccount } from "./domain/guardianship";

// Use cases (called by thin Server Action adapters in src/app)
export { addGuardian, resendGuardianInvite, revokeGuardian } from "./application/guardians";
export type { GuardianRow } from "./application/ports";

// Reads and wiring
export { memberGuardians } from "./infrastructure/guardian-queries";
export { guardianActor, guardianshipDeps } from "./infrastructure/wiring";

// UI
export { GuardiansCard } from "./ui/guardians-card";

// D135: guardians named in the student CSV import (pure planning, batch SQL, the port and its wiring)
export { EMPTY_GUARDIAN_PLAN, guardianCounts, joinFirstNames, maskedGuardiansByLine, planGuardians } from "./domain/import-guardians";
export type { GuardianDraft, GuardianFacts, GuardianPlan, GuardianTarget, PlannedAccount, PlannedLink } from "./domain/import-guardians";
export type { GuardianAccountRequest, GuardianImportPort } from "./application/import-ports";
export { applyGuardianLinksSql, loadGuardianFactsSql, type GuardianApplyResult } from "./infrastructure/guardian-batch-sql";
export { guardianImportPort } from "./infrastructure/privileged-guardian-batch";

// D136 — "Sou responsável por um aluno": requests of a signed-in account, decided by the school
export { cancelGuardianRequest, claimGuardian, decideGuardianRequest } from "./application/guardian-requests";
export type { PendingGuardianRequest } from "./application/guardian-request-ports";
export { pendingGuardianRequests } from "./infrastructure/guardian-request-queries";
export { claimActor, guardianRequestDeps } from "./infrastructure/guardian-request-wiring";
export { GuardianClaim } from "./ui/guardian-claim";
export { GuardianRequestsSection } from "./ui/guardian-requests-section";
