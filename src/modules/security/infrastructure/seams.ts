import type { BotChallenge, MfaPolicy } from "../application/ports";

/** Turnstile adapter slot (backlog): swap this for a verifier when TURNSTILE_SECRET_KEY ships. */
export const noopBotChallenge: BotChallenge = {
  enabled: false,
  verify: async () => true,
};

/**
 * MFA policy (D154): an account flagged `mfa_required` needs aal2 on every sign-in. The flag turns on when the
 * person activates the second step in "Minha conta" (optional); the super admin is asked by D120 regardless.
 */
export const pilotMfaPolicy: MfaPolicy = {
  requiresAal2: ({ mfaRequired }) => mfaRequired,
};
