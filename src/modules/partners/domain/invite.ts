import { z } from "zod";
import { singleLineText } from "@/shared/domain/text";

/** US6.1 — a school invites a store with three fields; the store completes its own profile. */
export const inviteStoreInput = z.object({
  tradeName: z.string().transform(singleLineText).pipe(z.string().min(2, "Use pelo menos 2 caracteres.").max(80, "Use até 80 caracteres.")),
  ownerEmail: z.string().trim().toLowerCase().pipe(z.email("Informe um e-mail válido.").max(254)),
  categoryId: z.string().regex(/^[a-z0-9_]{2,40}$/, "Escolha a categoria da loja."),
});
export type InviteStoreInput = z.output<typeof inviteStoreInput>;

/** What the school and the store may do to a parceria (the DB guard re-checks every transition). */
export type PartnershipAction = "accept" | "pause" | "resume" | "end" | "reinvite";
export const PARTNERSHIP_ACTIONS = ["accept", "pause", "resume", "end"] as const;
export const PARTNERSHIP_REASON_MIN = 10;
export const PARTNERSHIP_REASON_MAX = 300;

/** Pausing and ending tell the other side why (D142): the notice and the Painel banner quote the reason. */
export const needsReason = (action: (typeof PARTNERSHIP_ACTIONS)[number]) => action === "pause" || action === "end";

export const partnershipActionInput = z
  .object({ partnershipId: z.uuid(), action: z.enum(PARTNERSHIP_ACTIONS), reason: z.string().optional().transform((v) => singleLineText(v ?? "")) })
  .superRefine((v, ctx) => {
    if (!needsReason(v.action)) return;
    if (v.reason.length < PARTNERSHIP_REASON_MIN) ctx.addIssue({ code: "custom", path: ["reason"], message: `Explique o motivo (mínimo ${PARTNERSHIP_REASON_MIN} caracteres).` });
    else if (v.reason.length > PARTNERSHIP_REASON_MAX) ctx.addIssue({ code: "custom", path: ["reason"], message: `Use no máximo ${PARTNERSHIP_REASON_MAX} caracteres.` });
  })
  .transform((v) => ({ ...v, reason: needsReason(v.action) ? v.reason : null }));

export type Side = "school" | "partner";
type Status = "pending" | "active" | "paused" | "ended";

/** Mirror of `app_private.partnerships_guard`: school pauses/resumes/ends, the store accepts or pauses. */
export function transitionFor(side: Side, status: Status, action: (typeof PARTNERSHIP_ACTIONS)[number]): Status | null {
  if (action === "accept") return side === "partner" && status === "pending" ? "active" : null;
  if (action === "pause") return status === "active" ? "paused" : null;
  if (action === "resume") return side === "school" && status === "paused" ? "active" : null;
  return side === "school" && status !== "ended" ? "ended" : null;
}

export function actionsFor(side: Side, status: Status): readonly (typeof PARTNERSHIP_ACTIONS)[number][] {
  return PARTNERSHIP_ACTIONS.filter((a) => transitionFor(side, status, a) !== null);
}
