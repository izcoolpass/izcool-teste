// Domain
export { classifyAccountQuery, escapeLike, ROLE_LABEL, type AccountQuery, type AccountStatus } from "./domain/support";

export type { ViewableProfile } from "./domain/impersonation";
export { parseAccountListQuery, type AccountListQuery } from "./domain/account-list";

// Use cases
export { resendInvite, setAccountStatus, sendPasswordReset, signOutEverywhere } from "./application/account-actions";
export { changeEmailAssisted } from "./application/email-change";
export { accountDetail, echoable, listAccounts, searchAccounts, type AccountSearchOutcome } from "./application/read";
export { startSupportView, viewableProfiles } from "./application/impersonation";
export { unlockAttempts } from "./application/unlock";
export type { AccountDetail, AccountPage, AccountSummary, SupportActor, SupportDeps, SupportStore } from "./application/ports";

// Wiring
export { supportActor, supportDeps } from "./infrastructure/wiring";

// UI
export { AccountActions, type AccountActionHandlers } from "./ui/account-actions";
export { AccountActivity, AccountFacts, AccountProfiles } from "./ui/account-detail-sections";
export { AccountList } from "./ui/account-list";
export { AccountSearch, type SearchAction, type SearchState } from "./ui/account-search";
export { AccountResults, AccountStatusBadge } from "./ui/account-views";
