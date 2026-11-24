import { z } from "zod";
import { parseCpf } from "@/shared/domain/cpf";
import { addYears, parseCalendarDate } from "@/shared/domain/date";
import { CHANGE_FIELD_LABEL, type ChangeField } from "./change-request";
import { memberFields, optionalText, REGISTRABLE_KINDS, type RegistrableKind } from "./member";

/** D128. `school`: coordination or secretaria of the member's school. `admin`: the super admin (support). */
export type EditMode = "school" | "admin";

export const EDIT_REASON_MIN = 10;
export const EDIT_REASON_MAX = 500;

export const LOCKED_MESSAGE = "A pessoa já ativou a conta: nome, CPF e data de nascimento mudam só por pedido dela, em Solicitações.";
const EMAIL_LOCKED_MESSAGE = "A pessoa já ativou a conta: o e-mail é o login dela e muda pela conta dela.";
export const NOTHING_CHANGED_MESSAGE = "Nada mudou.";

/**
 * The edit form as posted. A key that is absent was not on the form (a locked field) and means
 * "no change"; a blank CPF means "keep"; a blank e-mail, phone or detail clears it.
 */
export function memberEditInput(today: string) {
  const f = memberFields(today);
  return z.object({
    memberId: z.uuid(),
    kind: z.enum(REGISTRABLE_KINDS),
    fullName: f.fullName.optional(),
    cpf: z
      .string()
      .transform((v, ctx) => {
        if (v.trim() === "") return undefined;
        const cpf = parseCpf(v);
        if (!cpf) ctx.addIssue({ code: "custom", message: "Informe um CPF válido." });
        return cpf ?? undefined;
      })
      .optional(),
    birthDate: f.birthDate.optional(),
    email: f.email.optional(),
    phone: f.phone.optional(),
    enrollmentCode: optionalText(60).optional(),
    course: optionalText(120).optional(),
    classGroup: optionalText(60).optional(),
    validUntil: z
      .string()
      .transform((v, ctx) => {
        if (v.trim() === "") return null;
        const date = parseCalendarDate(v);
        if (!date) ctx.addIssue({ code: "custom", message: "Informe a validade como dd/mm/aaaa." });
        return date;
      })
      .optional(),
    jobTitle: optionalText(80).optional(),
    department: optionalText(80).optional(),
    reason: z.string().trim().max(EDIT_REASON_MAX, `Use no máximo ${EDIT_REASON_MAX} caracteres.`).default(""),
  });
}
export type MemberEditPatch = z.output<ReturnType<typeof memberEditInput>>;

/** The card as it is stored, as far as an edit cares. */
export interface EditableMember {
  kind: RegistrableKind;
  activated: boolean;
  fullName: string;
  cpfDigest: string;
  /** Already masked (***.456.789-**): the audit never sees a full CPF. */
  cpfMasked: string;
  birthDate: string;
  email: string | null;
  phone: string | null;
  validUntil: string | null;
  enrollmentCode: string | null;
  course: string | null;
  classGroup: string | null;
  jobTitle: string | null;
  department: string | null;
}

export type MemberChanges = Partial<{
  fullName: string;
  /** Plain digits: the use case seals and digests them. */
  cpf: string;
  birthDate: string;
  email: string | null;
  phone: string | null;
  validUntil: string | null;
  enrollmentCode: string | null;
  course: string | null;
  classGroup: string | null;
  jobTitle: string | null;
  department: string | null;
}>;

export type EditRefusal =
  | { reason: "nothing_changed" }
  | { reason: "locked" | "invalid"; fields: Record<string, string[]> };

export type EditPlan =
  | { ok: true; changes: MemberChanges; before: Record<string, string | null>; after: Record<string, string | null> }
  | ({ ok: false } & EditRefusal);

type PersonalKey = "fullName" | "cpf" | "birthDate" | "email" | "phone";
const PERSONAL_KEYS: ReadonlySet<keyof MemberChanges> = new Set<PersonalKey>(["fullName", "cpf", "birthDate", "email", "phone"]);
/** What the audit stores for a personal field: that it changed, never the value. */
export const PERSONAL_CHANGED = "changed";
const PERSONAL_AUDIT_KEYS = new Set(["full_name", "cpf", "birth_date", "email", "phone"]);

/** Audit keys (snake_case) of each editable field. */
const AUDIT_KEY = {
  fullName: "full_name", cpf: "cpf", birthDate: "birth_date", email: "email", phone: "phone", validUntil: "valid_until",
  enrollmentCode: "enrollment_code", course: "course", classGroup: "class_group", jobTitle: "job_title", department: "department",
} as const satisfies Record<keyof MemberChanges, string>;

const STUDENT_TEXT = ["enrollmentCode", "course", "classGroup"] as const;
const EMPLOYEE_TEXT = ["jobTitle", "department"] as const;

/**
 * Decides what an edit writes. Pure: the store hands over the locked row and the transaction applies
 * the answer. School staff may not touch name, CPF, birth date or e-mail once the person has an
 * account (D128); the super admin may. A card's validity follows the registration rule (a future
 * day, within 10 years) only when it is the field being changed, so an already expired card can
 * still have its class corrected.
 */
export function planMemberEdit(current: EditableMember, patch: MemberEditPatch, ctx: { mode: EditMode; today: string; digest(cpf: string): string }): EditPlan {
  const changes: MemberChanges = {};
  const locked: Record<string, string[]> = {};
  const invalid: Record<string, string[]> = {};
  const lockedForSchool = ctx.mode === "school" && current.activated;

  if (patch.fullName !== undefined && patch.fullName !== current.fullName) changes.fullName = patch.fullName;
  if (patch.cpf !== undefined && ctx.digest(patch.cpf) !== current.cpfDigest) changes.cpf = patch.cpf;
  if (patch.birthDate !== undefined && patch.birthDate !== current.birthDate) changes.birthDate = patch.birthDate;
  if (lockedForSchool) {
    for (const key of ["fullName", "cpf", "birthDate"] as const) if (changes[key] !== undefined) locked[key] = [LOCKED_MESSAGE];
  }
  if (patch.email !== undefined && patch.email !== current.email) {
    if (lockedForSchool) locked.email = [EMAIL_LOCKED_MESSAGE];
    else changes.email = patch.email;
  }
  if (patch.phone !== undefined && patch.phone !== current.phone) changes.phone = patch.phone;

  if (current.kind === "student") {
    for (const key of STUDENT_TEXT) if (patch[key] !== undefined && patch[key] !== current[key]) changes[key] = patch[key];
    if (patch.validUntil !== undefined && patch.validUntil !== current.validUntil) {
      const date = patch.validUntil;
      // School staff: a future day (the registration rule). Support may also record an expired card.
      const tooEarly = date !== null && (ctx.mode === "admin" ? date < "1900-01-01" : date <= ctx.today);
      if (date === null) {
        invalid.validUntil = ["A validade é obrigatória para aluno. Informe a nova data (dd/mm/aaaa)."];
      } else if (tooEarly || date > addYears(ctx.today, 10)) {
        invalid.validUntil = [ctx.mode === "admin" ? "Use uma data até 10 anos à frente (dd/mm/aaaa)." : "Use uma data futura, em até 10 anos (dd/mm/aaaa)."];
      } else changes.validUntil = date;
    }
  } else {
    for (const key of EMPLOYEE_TEXT) if (patch[key] !== undefined && patch[key] !== current[key]) changes[key] = patch[key];
  }

  if (Object.keys(locked).length > 0) return { ok: false, reason: "locked", fields: locked };
  if (Object.keys(invalid).length > 0) return { ok: false, reason: "invalid", fields: invalid };
  const keys = Object.keys(changes) as Array<keyof MemberChanges>;
  if (keys.length === 0) return { ok: false, reason: "nothing_changed" };

  const before: Record<string, string | null> = {};
  const after: Record<string, string | null> = {};
  for (const key of keys) {
    // The audit chain is append-only and outlives an LGPD erasure: personal data never goes in it,
    // only the fact that the field changed. Enrollment data (class, course, validity) keeps old → new.
    if (PERSONAL_KEYS.has(key)) {
      before[AUDIT_KEY[key]] = null;
      after[AUDIT_KEY[key]] = PERSONAL_CHANGED;
      continue;
    }
    before[AUDIT_KEY[key]] = current[key as Exclude<keyof MemberChanges, PersonalKey>] ?? null;
    after[AUDIT_KEY[key]] = changes[key] ?? null;
  }
  return { ok: true, changes, before, after };
}

// ---------------------------------------------------------------------------------------------
// The "Alterações" card: how an audit row reads to a person.
// ---------------------------------------------------------------------------------------------

const AUDIT_LABEL: Record<string, string> = {
  full_name: "Nome completo", cpf: "CPF", birth_date: "Data de nascimento", email: "E-mail", phone: "Celular", valid_until: "Validade",
  enrollment_code: "Número de matrícula", course: "Curso", class_group: "Turma", job_title: "Cargo", department: "Setor",
};
const DATE_KEYS = new Set(["birth_date", "valid_until"]);

/** The platform's name as the brand kit spells it in prose (the domain layer may not import the brand config). */
const PLATFORM_AUTHOR = "Izcool pass (suporte)";

const ROLE_LABEL: Record<string, string> = { school_admin: "Coordenação", school_staff: "Secretaria" };

/** "Coordenação: Fulana", "Izcool pass (suporte)", or just the name when the role is unknown. */
export function actorLabel(role: string | null, name: string | null): string {
  if (role === "super_admin") return PLATFORM_AUTHOR;
  const who = name ?? "Pessoa removida";
  return role && ROLE_LABEL[role] ? `${ROLE_LABEL[role]}: ${who}` : who;
}

const shown = (key: string, value: unknown): string => {
  if (value === null || value === undefined || value === "") return "vazio";
  const text = String(value);
  return DATE_KEYS.has(key) ? text.split("-").reverse().join("/") : text;
};

export interface MemberEditChange {
  label: string;
  /** Null for personal fields: the audit keeps only that they changed. */
  before: string | null;
  after: string;
}

export interface MemberEditEntry {
  id: string;
  at: string;
  author: string;
  /** `school`: edited by the school; `support`: by the platform; `request`: the person's own correction request, approved. */
  via: "school" | "support" | "request";
  changes: MemberEditChange[];
  /** The approved correction request, when `via` is `request`. */
  requestField: string | null;
  reason: string | null;
}

export interface EditHistoryRecord {
  id: string;
  at: string;
  action: string;
  actorName: string | null;
  actorRole: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

/** One audit row of `app.member_edit_history` as a card entry. Unknown keys are skipped, never shown raw. */
export function toEditEntry(r: EditHistoryRecord): MemberEditEntry {
  const via = r.action === "support.member_update" ? "support" : r.action === "member.change_request" ? "request" : "school";
  const after = r.after ?? {};
  const before = r.before ?? {};
  const changes = via === "request"
    ? []
    : Object.keys(after).filter((k) => AUDIT_LABEL[k]).map((k) =>
        PERSONAL_AUDIT_KEYS.has(k) ? { label: AUDIT_LABEL[k]!, before: null, after: "alterado" } : { label: AUDIT_LABEL[k]!, before: shown(k, before[k]), after: shown(k, after[k]) });
  const field = typeof after.field === "string" ? after.field : null;
  return {
    id: r.id, at: r.at, author: actorLabel(r.actorRole, r.actorName), via, changes,
    requestField: via === "request" && field ? (CHANGE_FIELD_LABEL[field as ChangeField] ?? null) : null,
    reason: r.reason,
  };
}
