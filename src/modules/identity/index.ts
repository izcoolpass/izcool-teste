// Domain
export { PASSWORD_MIN } from "./domain/credentials";
export { impersonableProfiles, untilLabel, type ImpersonationInfo } from "./domain/impersonation";
export { areaOf, catalogCardsOf, guardianScopeName, homeOf, openCardOf, profileKey, profileLabel, type CardProfile, type DependentProfile, type GuardianProfile, type OpenCard, type Profile, type RoleProfile, type StaffRole } from "./domain/profiles";

// Use cases (called by thin Server Action adapters in src/app with `identityDeps()`)
export { completeActivation, startActivation } from "./application/activation";
export { accountIpKey, normaliseIp, subjectTag, type DigestDomain, type IdentityDeps, type RequestInfo } from "./application/deps";
export { confirmEmailLink } from "./application/email-link";
export { acceptInvite } from "./application/invite";
export { login } from "./application/login";
export { demoLogin } from "./application/demo-login";
export { changePassword, requestRecovery, resetPassword } from "./application/passwords";
export { requestEmailChange } from "./application/email-change";
export { nextEmailChangeAt, formatEmailChangeDate } from "./domain/email-change";
export { PHONE_HELP, readAccountProfile, updateAccountProfile, type AccountProfile, type AccountProfileDeps } from "./application/account-profile";

// Request-bound infrastructure
export { recordVisit } from "./infrastructure/privileged-visit";
export { ADMIN_VERIFICATION_PATH, enterSignedIn, requireActor, requireSession, sessionState, type Actor, type SessionState } from "./infrastructure/guard";
export { clearImpersonationCookie, setImpersonationCookie } from "./infrastructure/impersonation-cookie-store";
export { endImpersonation, startImpersonation, loadTargetContext } from "./infrastructure/impersonation-repo";
export { endSession, homeFor, selectProfile } from "./infrastructure/profile-session";
export { identityDeps } from "./infrastructure/wiring";
export { confirmPassword, supabaseMailer } from "./infrastructure/supabase-mailer";
export { accountProfileDeps } from "./infrastructure/account-profile-repo";
export { deliverOutbox } from "./infrastructure/privileged-outbox-worker";

// UI (server-safe barrels re-export client leaves)
export { AccountProfileForm } from "./ui/account-profile-form";
export { AccountEmail } from "./ui/account-email";
export { ActivationForm } from "./ui/activation-form";
export { AuthFrame, AuthHeading } from "./ui/auth-frame";
export type { FormState } from "@/shared/ui/form-status";
export { DemoLoginForm } from "./ui/demo-login-form";
export { LoginForm } from "./ui/login-form";
export { NewPasswordForm } from "./ui/new-password-form";
export { ProfilePicker } from "./ui/profile-picker";
export { RecoveryForm } from "./ui/recovery-form";
export { SubmitForm } from "./ui/submit-form";
