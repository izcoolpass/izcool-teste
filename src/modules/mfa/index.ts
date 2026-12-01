// Domain
export { ADMIN_HOME, APP_VERIFICATION_BASE, safeAdminNext, safeAppNext } from "./domain/admin-next";
export { RECOVERY_CODE_COUNT, generateRecoveryCodes, normalizeRecoveryCode, parseTotpCode } from "./domain/codes";

// Use cases (called by thin Server Action adapters in src/app with `mfaDeps()`)
export { verifyChallenge } from "./application/challenge";
export { confirmEnrollment, regenerateRecoveryCodes, startEnrollment } from "./application/enroll";
export { recoverAccess } from "./application/recovery";
export { hasVerifiedFactor, readMfaStatus, type MfaStatus } from "./application/status";
export type { EnrollmentStart, MfaDeps } from "./application/ports";

// Request-bound infrastructure
export { mfaDeps } from "./infrastructure/wiring";

// UI
export { CodeForm } from "./ui/code-form";
export { EnrollFlow } from "./ui/enroll-flow";
export { MfaAccountPanel } from "./ui/account-panel";
export { MfaGuide } from "./ui/mfa-guide";
