import type { BotChallenge, MfaPolicy } from "../application/ports";

/** Turnstile adapter slot (backlog): swap this for a verifier when TURNSTILE_SECRET_KEY ships. */
export const noopBotChallenge: BotChallenge = {
  enabled: false,
  verify: async () => true,
};

/**
 * MFA policy seam (backlog, US2.8). Today only accounts explicitly flagged `mfa_required` would
 * need aal2 — and no flow sets that flag yet, so nothing is enforced until TOTP enrollment ships.
 */
export const pilotMfaPolicy: MfaPolicy = {
  requiresAal2: ({ mfaRequired }) => mfaRequired,
};
