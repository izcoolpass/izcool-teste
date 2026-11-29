import { z } from "zod";
import { isUnder18 } from "@/shared/domain/age";
import { canonicalEmail } from "@/shared/domain/email";

/**
 * D134: a responsável is an account linked to a STUDENT card. Pure rules: relationships, the limit
 * of two, the 18th-birthday cut-off, the decision between "active at once" and "invite", masking.
 */

export const GUARDIAN_LIMIT = 2;

export const RELATIONSHIPS = ["mother", "father", "legal_guardian", "other"] as const;
export type GuardianRelationship = (typeof RELATIONSHIPS)[number];

export const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  mother: "Mãe",
  father: "Pai",
  legal_guardian: "Responsável legal",
  other: "Outro",
};

export type GuardianshipStatus = "invited" | "active" | "revoked";

export const GUARDIANSHIP_STATUS_LABEL: Record<Exclude<GuardianshipStatus, "revoked">, string> = {
  invited: "Convite enviado",
  active: "Ativo",
};

/** A student has room for another guardian while fewer than two links are live (invited or active). */
export function hasRoomForGuardian(liveLinks: number): boolean {
  return liveLinks < GUARDIAN_LIMIT;
}

export { eighteenthBirthday, isUnder18 } from "@/shared/domain/age";

export type CardStatus = "active" | "suspended" | "cancelled" | "graduated" | "dismissed";

/**
 * Mirror of `app_private.ward_is_open` (the database decides; this explains and tests the rule): an
 * ACTIVE link, a student card that is active or suspended, and a student under 18 today.
 */
export function wardIsOpen(facts: { linkStatus: GuardianshipStatus; cardStatus: CardStatus; birthDate: string; today: string }): boolean {
  return facts.linkStatus === "active" && (facts.cardStatus === "active" || facts.cardStatus === "suspended") && isUnder18(facts.birthDate, facts.today);
}

export type KnownAccount = { accountId: string; status: "invited" | "active" | "suspended" } | null;

export type LinkPlan =
  /** No account with that e-mail: create it (invited) and send the invite. */
  | { kind: "invite_new" }
  /** The account never accepted its own invite: link as invited and queue a fresh invite. */
  | { kind: "invite_existing"; accountId: string }
  /** A live account: the link is active at once and the person gets a notice. */
  | { kind: "activate"; accountId: string }
  | { kind: "refuse" };

export type AcceptedPlan = Exclude<LinkPlan, { kind: "refuse" }>;

/** How a new link is made, from what the e-mail already is (the D114 canonical comparison happens in the lookup). */
export function planLink(account: KnownAccount): LinkPlan {
  if (!account) return { kind: "invite_new" };
  if (account.status === "suspended") return { kind: "refuse" };
  return account.status === "active" ? { kind: "activate", accountId: account.accountId } : { kind: "invite_existing", accountId: account.accountId };
}

/** `an***@gmail.com`: enough for the school to recognise the address, never the whole of it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

/** The first name only: what the notice e-mail and the profile label say about the child. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

const personName = z
  .string()
  .trim()
  .min(2, "Informe o nome completo.")
  .max(120, "Use até 120 caracteres.")
  .transform((v) => v.replace(/\s+/g, " "));

export const addGuardianInput = z.object({
  memberId: z.uuid(),
  fullName: personName,
  email: z.string().trim().max(254, "Informe um e-mail válido.").pipe(z.email("Informe um e-mail válido.")).transform((v) => v.toLowerCase()),
  relationship: z.enum(RELATIONSHIPS, "Escolha o parentesco."),
});
export type AddGuardianInput = z.infer<typeof addGuardianInput>;

export const revokeGuardianInput = z.object({
  guardianshipId: z.uuid(),
  reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280, "Use até 280 caracteres."),
});
export type RevokeGuardianInput = z.infer<typeof revokeGuardianInput>;

export const resendGuardianInput = z.object({ guardianshipId: z.uuid() });

/** Two spellings of one inbox (D114) are the same address. */
export function sameInbox(a: string, b: string): boolean {
  return canonicalEmail(a) === canonicalEmail(b);
}
