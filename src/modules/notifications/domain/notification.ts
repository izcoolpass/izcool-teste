import { z } from "zod";
import type { ClientTerms } from "@/shared/domain/client-terms";

/** D145 — member notifications and the school's notice. Pure rules; the automatic copy and the recipients live in SQL, in the decision's transaction. */

export const NOTIFICATIONS_PAGE_SIZE = 20;
/** Notices a school may send in any 7 days (the database enforces it too). */
export const NOTICE_WEEKLY_CAP = 3;

export const NOTICE_AUDIENCES = ["all", "students", "employees", "dependents"] as const;
export type NoticeAudience = (typeof NOTICE_AUDIENCES)[number];

export const TITLE_MAX = 120;
export const BODY_MAX = 500;

export function audienceLabel(audience: NoticeAudience, t: Pick<ClientTerms, "Students" | "Employees">): string {
  switch (audience) {
    case "all": return "Todos os membros";
    case "students": return t.Students;
    case "employees": return t.Employees;
    case "dependents": return "Dependentes";
  }
}

export function audienceHint(audience: NoticeAudience, t: Pick<ClientTerms, "students">): string {
  switch (audience) {
    case "all": return `Membros ativos com acesso ao app. Os responsáveis dos ${t.students} menores recebem junto.`;
    case "students": return `Só ${t.students}. Os responsáveis dos menores recebem junto.`;
    case "employees": return "Só quem trabalha aqui e tem acesso ao app.";
    case "dependents": return "Dependentes com acesso ao app e os titulares dos dependentes menores.";
  }
}

const text = (min: number, max: number, what: string) =>
  z.string().trim().min(min, `${what} precisa de pelo menos ${min} caracteres.`).max(max, `${what} aceita até ${max} caracteres.`);

export const noticeInput = z.object({
  title: text(2, TITLE_MAX, "O título"),
  body: text(2, BODY_MAX, "O texto"),
  audience: z.enum(NOTICE_AUDIENCES, "Escolha quem recebe o aviso."),
  /** D155: also push to phones (checkbox: "on"/"true"; absent = false). The school may do it in 1 notice a week. */
  push: z.string().optional().transform((v) => v === "on" || v === "true"),
});
export type NoticeInput = z.infer<typeof noticeInput>;

/** One id (mark that notice) or none (mark all). */
export const markReadInput = z.object({ id: z.uuid().optional() });

/** `?page=` → a whole page number of at least 1. */
export function pageOf(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

/** A notice's link only goes to an internal path: the same pattern as `notifications_deep_link_check` (no `//host`, at most 200 characters after the slash). */
export function internalLink(link: string | null): string | null {
  return link !== null && /^\/([A-Za-z0-9_\-?=&.][A-Za-z0-9/_\-?=&.]{0,199})?$/.test(link) ? link : null;
}

/** Kinds written only for staff accounts (counter courtesy, D153 monthly report, store partnership, offline uses): never in the member inbox. */
export const STAFF_ONLY_KINDS = ["courtesy_granted", "monthly_report", "partnership_changed", "offline_invalidated", "dependent_slot_requested", "counter_photo_refused", "network_unit_status", "network_capacity", "network_monthly_summary"] as const;

/**
 * Which notices the active profile sees (D145, owner validation 2026-12-11). Notices about one card carry its
 * `member_id` and show only in that card's profile; notices to the account show in its own profiles. A delegated
 * profile (a guardian's ward, a holder's minor dependent) shows the card's notices plus the account's notices
 * from the day the link began, so a new dependent never opens on the holder's old inbox.
 */
export interface InboxScope {
  accountId: string;
  /** The card the active profile opens; null for a staff profile (which sees only account notices). */
  memberId: string | null;
  /** A card opened from someone else's login (guardian or dependent profile). */
  delegated: boolean;
}

/** Structural on purpose: the domain stays free of the identity module. */
type ProfileLike = { kind: "role" | "card" | "guardian" | "dependent"; id: string; memberId?: string };

export function inboxScope(accountId: string, profile: ProfileLike): InboxScope {
  if (profile.kind === "role") return { accountId, memberId: null, delegated: false };
  if (profile.kind === "card") return { accountId, memberId: profile.id, delegated: false };
  return { accountId, memberId: profile.memberId ?? null, delegated: true };
}
