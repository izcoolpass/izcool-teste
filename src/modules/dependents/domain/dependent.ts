import { z } from "zod";
import { isUnder18 } from "@/shared/domain/age";
import { parseCpf, type Cpf } from "@/shared/domain/cpf";
import { parseBirthDate } from "@/shared/domain/date";

/**
 * D144 — dependents: the holder (student or employee) asks, the school or the RH decides. Pure rules:
 * the request input, the choice of slot, the status moves and the slot view. The database repeats the
 * structural parts (constraints, the 6-month lock trigger).
 */

/** D07: at most 4 dependents per holder (2 free + a paid pack of 2). */
export const MAX_SLOTS = 4;

export const RELATIONSHIP_LABEL = {
  conjuge: "Cônjuge", companheiro: "Companheiro(a)", filho: "Filho(a)", enteado: "Enteado(a)", pai: "Pai", mae: "Mãe", irmao: "Irmão(ã)",
  avo: "Avô(ó)", neto: "Neto(a)", bisavo: "Bisavô(ó)", tio: "Tio(a)", sobrinho: "Sobrinho(a)", primo: "Primo(a)", padrasto: "Padrasto/madrasta",
  meio_irmao: "Meio-irmão(ã)", sogro: "Sogro(a)", genro_nora: "Genro/nora", cunhado: "Cunhado(a)", padrinho: "Padrinho/madrinha",
  afilhado: "Afilhado(a)", filho_adotivo: "Filho(a) adotivo(a)", tutelado: "Tutelado(a)", curatelado: "Curatelado(a)", amigo: "Amigo(a)",
  colega_republica: "Colega de república", outro: "Outro",
} as const;
export type DependentRelationship = keyof typeof RELATIONSHIP_LABEL;
/** "Filho(a)" or "Outro (vizinho)": the label and the free-text note when there is one. */
export const relationshipText = (relationship: DependentRelationship, note: string | null): string =>
  note ? `${RELATIONSHIP_LABEL[relationship]} (${note})` : RELATIONSHIP_LABEL[relationship];
export const DEPENDENT_RELATIONSHIPS = Object.keys(RELATIONSHIP_LABEL) as [DependentRelationship, ...DependentRelationship[]];

export const DEPENDENT_STATUSES = ["pending", "approved", "rejected", "removed"] as const;
export type DependentStatus = (typeof DEPENDENT_STATUSES)[number];

export const DEPENDENT_STATUS_LABEL: Record<DependentStatus, string> = {
  pending: "Em análise",
  approved: "Aprovado",
  rejected: "Recusado",
  removed: "Removido",
};

export const REASON_MIN = 3;
export const REASON_MAX = 280;
export const SWITCH_REASON_MIN = 10;
export const SWITCH_REASON_MAX = 500;

const NOTE_MIN = 2;
const NOTE_MAX = 80;

/** Moves the database allows (mirror of `app_private.dependent_links_decide`). */
const MOVES: Record<DependentStatus, readonly DependentStatus[]> = {
  pending: ["approved", "rejected", "removed"],
  approved: ["removed"],
  rejected: ["pending"],
  removed: ["pending"],
};
export const canMove = (from: DependentStatus, to: DependentStatus): boolean => MOVES[from].includes(to);

/** Eighteen or older on the school calendar day: the dependent gets a login of their own (D03). */
export const isAdultOn = (birthDate: string, today: string): boolean => !isUnder18(birthDate, today);

export interface DependentDraft {
  fullName: string;
  cpf: Cpf;
  birthDate: string;
  relationship: DependentRelationship;
  relationshipNote: string | null;
  /** Only adults have one (their login). Null for a minor, whatever was typed. */
  email: string | null;
  adult: boolean;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The request form. `today` is the school calendar day (`YYYY-MM-DD`), which decides who is an adult. */
export function requestDependentInput(today: string) {
  return z
    .object({
      fullName: z.string().trim().min(3, "Informe o nome completo.").max(120, "Use até 120 caracteres.").transform((v) => v.replace(/\s+/g, " ")),
      cpf: z.string().trim().transform((v, ctx) => {
        const cpf = parseCpf(v);
        if (!cpf) ctx.addIssue({ code: "custom", message: "Informe um CPF válido." });
        return cpf ?? z.NEVER;
      }),
      birthDate: z.string().trim().transform((v, ctx) => {
        const date = parseBirthDate(v, today);
        if (!date) ctx.addIssue({ code: "custom", message: "Informe a data de nascimento (dd/mm/aaaa)." });
        return date ?? z.NEVER;
      }),
      relationship: z.enum(DEPENDENT_RELATIONSHIPS, "Escolha o parentesco."),
      relationshipNote: z.string().optional(),
      email: z.string().optional(),
    })
    .transform((v, ctx): DependentDraft => {
      const adult = isAdultOn(v.birthDate, today);
      const note = text(v.relationshipNote);
      if (v.relationship === "outro" && (note.length < NOTE_MIN || note.length > NOTE_MAX)) {
        ctx.addIssue({ code: "custom", path: ["relationshipNote"], message: `Descreva o parentesco (de ${NOTE_MIN} a ${NOTE_MAX} caracteres).` });
      }
      const email = text(v.email).toLowerCase();
      if (adult && !z.email().max(254).safeParse(email).success) {
        ctx.addIssue({ code: "custom", path: ["email"], message: "Quem tem 18 anos ou mais precisa de um e-mail para entrar." });
      }
      return {
        fullName: v.fullName, cpf: v.cpf, birthDate: v.birthDate, relationship: v.relationship,
        relationshipNote: v.relationship === "outro" ? note : null, email: adult ? email : null, adult,
      };
    });
}

const reason = z.string().trim().min(REASON_MIN, `Explique o motivo (mínimo ${REASON_MIN} caracteres).`).max(REASON_MAX, `Use até ${REASON_MAX} caracteres.`);

export const decideDependentInput = z
  .object({ memberId: z.uuid(), decision: z.enum(["approve", "reject"], "Escolha aprovar ou recusar."), reason: z.string().trim().max(REASON_MAX, `Use até ${REASON_MAX} caracteres.`).default("") })
  .superRefine((v, ctx) => {
    if (v.decision === "reject" && v.reason.length < REASON_MIN) ctx.addIssue({ code: "custom", path: ["reason"], message: `Explique o motivo (mínimo ${REASON_MIN} caracteres).` });
  });

export const reactivateDependentInput = z.object({ memberId: z.uuid() });

export const inviteDependentInput = z.object({
  memberId: z.uuid(),
  email: z.string().trim().toLowerCase().pipe(z.email("Informe um e-mail válido.").max(254, "Use até 254 caracteres.")),
});

export const removeDependentInput = z.object({ memberId: z.uuid(), reason });

/** D160 — the super admin removes a dependent of any institution, as support: a longer reason, the school named in the form. */
export const platformRemoveDependentInput = z.object({
  schoolId: z.uuid(),
  memberId: z.uuid(),
  reason: z.string().trim().min(SWITCH_REASON_MIN, `Explique o motivo (mínimo ${SWITCH_REASON_MIN} caracteres).`).max(REASON_MAX, `Use até ${REASON_MAX} caracteres.`),
});

export const setDependentsEnabledInput = z.object({
  schoolId: z.uuid(),
  enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
  reason: z.string().trim().min(SWITCH_REASON_MIN, `Explique o motivo (mínimo ${SWITCH_REASON_MIN} caracteres).`).max(SWITCH_REASON_MAX, `Use no máximo ${SWITCH_REASON_MAX} caracteres.`),
});

// ---------------------------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------------------------

export type SlotType = "free" | "paid";

/** One slot of a holder as the database reports it; `live` = a pending or approved dependent sits in it, `locked` = D10 lock still running. */
export interface SlotFact {
  id: string;
  index: number;
  type: SlotType;
  live: boolean;
  locked: boolean;
  lockedUntil: string | null;
}

export type SlotChoice =
  | { kind: "slot"; slotId: string }
  /** Every free slot is taken or locked and at least one is only locked: the earliest end of the lock. */
  | { kind: "locked"; until: string | null }
  /** Only paid slots are left: billing is not live, so they show "em breve" (D144). */
  | { kind: "paid_only" }
  | { kind: "full" };

/** The first free slot that is neither taken nor locked. Paid slots are never chosen. */
export function pickSlot(slots: readonly SlotFact[]): SlotChoice {
  const ordered = [...slots].sort((a, b) => a.index - b.index);
  const free = ordered.filter((s) => s.type === "free");
  const open = free.find((s) => !s.live && !s.locked);
  if (open) return { kind: "slot", slotId: open.id };
  const locked = free.filter((s) => !s.live && s.locked);
  if (locked.length > 0) return { kind: "locked", until: locked.map((s) => s.lockedUntil).filter((v): v is string => v !== null).sort()[0] ?? null };
  return ordered.some((s) => s.type === "paid") ? { kind: "paid_only" } : { kind: "full" };
}

/** How many slots a school's layout holds: free first, then paid, never above the cap of 4. */
export function layoutOf(free: number, paid: number): { free: number; paid: number } {
  const f = Math.min(Math.max(free, 0), MAX_SLOTS);
  return { free: f, paid: Math.min(Math.max(paid, 0), MAX_SLOTS - f) };
}

export type SlotState = "available" | "pending" | "approved" | "locked" | "soon";

export interface SlotRow {
  index: number;
  type: SlotType;
  locked: boolean;
  lockedUntil: string | null;
  /** The pending or approved dependent in the slot. */
  occupant: { memberId: string; status: "pending" | "approved" } | null;
}

export interface SlotView {
  index: number;
  type: SlotType;
  state: SlotState;
  lockedUntil: string | null;
  memberId: string | null;
}

/**
 * What the holder sees: one entry per slot of the school layout (rows missing in the database are
 * still shown, as available), paid slots without a dependent as "soon" (em breve).
 */
export function slotViews(layout: { free: number; paid: number }, rows: readonly SlotRow[]): SlotView[] {
  const { free, paid } = layoutOf(layout.free, layout.paid);
  const byIndex = new Map(rows.map((r) => [r.index, r]));
  const total = Math.min(Math.max(free + paid, ...rows.map((r) => r.index)), MAX_SLOTS);
  const views: SlotView[] = [];
  for (let index = 1; index <= total; index += 1) {
    const row = byIndex.get(index);
    const type: SlotType = row?.type ?? (index <= free ? "free" : "paid");
    const state: SlotState = row?.occupant ? row.occupant.status : row?.locked ? "locked" : type === "paid" ? "soon" : "available";
    views.push({ index, type, state, lockedUntil: row?.locked ? row.lockedUntil : null, memberId: row?.occupant?.memberId ?? null });
  }
  return views;
}
