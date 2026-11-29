import { clientTerms, memberKindWord, type ClientTerms } from "@/shared/domain/client-terms";
import { maskCpf } from "@/shared/domain/cpf";
import type { GuardianCell } from "./import-guardians";
import type { MemberInput, MemberStatus, RegistrableKind } from "./member";

/**
 * US3.3 planning, pure: the same function runs for the dry run and again inside the apply
 * transaction (under the import lock), so what the school approved is what happens.
 */

export type ImportMode = "upsert" | "full_sync";

export interface LineError {
  line: number;
  /** The name written on that line of the file, so the school can find the row. */
  name?: string;
  field: string | null;
  message: string;
}

/** An automatic adjustment the school should know about; the row still imports. */
export interface LineWarning {
  line: number;
  name?: string;
  message: string;
}

/** Distinct lines with at least one error: what the school counts as "linhas com erro". */
export function failedLines(errors: ReadonlyArray<{ line: number }>): number {
  return new Set(errors.map((e) => e.line)).size;
}

export interface ValidRow {
  line: number;
  digest: string;
  input: MemberInput;
  /** D138: a student without validity in the sheet; a NEW card gets this suggested day, an existing one keeps its own. ISO date. */
  createValidUntil?: string;
  /** D135: guardians named on this line (students only), already read and validated. */
  guardians?: readonly GuardianCell[];
}

/** A student of the file that can take guardians (same shape as the guardianship module's `GuardianTarget`). */
export interface PlanGuardianTarget {
  /** CPF digest of the line. */
  key: string;
  line: number;
  studentName: string;
  /** Null while the student is still to be created. */
  memberId: string | null;
  birthDate: string;
  ownEmail: string | null;
  drafts: readonly GuardianCell[];
}

/** The current state of a member this file matched by CPF digest. */
export interface ExistingMember {
  id: string;
  kind: RegistrableKind | "dependent";
  status: MemberStatus;
  fullName: string;
  birthDate: string;
  email: string | null;
  phone: string | null;
  validUntil: string | null;
  enrollmentCode: string | null;
  course: string | null;
  classGroup: string | null;
  jobTitle: string | null;
  department: string | null;
  /** The person already has an account: name and birth date are theirs to correct (via request). */
  activated: boolean;
}

export interface Snapshot {
  byDigest: ReadonlyMap<string, ExistingMember>;
  /** email → id of the member of this school that already uses it. */
  emailOwners: ReadonlyMap<string, string>;
  /** Active students of the school whose CPF is NOT in the file (full_sync only). */
  missingActive: ReadonlyArray<{ id: string; fullName: string }>;
  activeCount: number;
  memberLimit: number;
}

export type Values = Pick<ExistingMember, "fullName" | "birthDate" | "email" | "phone" | "validUntil" | "enrollmentCode" | "course" | "classGroup" | "jobTitle" | "department">;

/** One field that changes in an update. Both sides null: changed, but the value is not shown (e-mail, phone). */
export interface FieldChange {
  label: string;
  from: string | null;
  to: string | null;
}

export interface MemberChange {
  id: string;
  line: number;
  values: Values;
  fullName: string;
  /** Masked: this travels to the browser (D39). */
  cpfMasked: string;
  changes: FieldChange[];
}

export interface ImportPlan {
  total: number;
  creates: ValidRow[];
  updates: MemberChange[];
  /**
   * Suspended members found in the file. An import NEVER reactivates anyone: reactivation is a
   * manual, audited action. They are listed so the school knows whom to review.
   */
  suspendedInFile: ReadonlyArray<{ id: string; fullName: string; line: number }>;
  /** Their data updates (status untouched) — only when the school explicitly opted in. */
  suspendedUpdates: MemberChange[];
  unchanged: number;
  closed: number;
  suspensions: ReadonlyArray<{ id: string; fullName: string }>;
  errors: LineError[];
  warnings: LineWarning[];
  /** D135: the lines of students that are created or kept and name guardians. */
  guardianTargets: PlanGuardianTarget[];
  activeAfter: number;
  memberLimit: number;
  /** Why apply must be refused, or null when the plan can be applied. */
  blocked: "over_limit" | "errors_in_full_sync" | "nothing_to_do" | null;
}

const CLOSED: readonly MemberStatus[] = ["cancelled", "graduated", "dismissed"];

/**
 * Empty cells never erase data: a value from the file wins only when it is present. Name and birth
 * date are required in the file, so they update — except for someone who already activated the
 * account: those two are then corrected by the person through a request.
 */
export function mergeValues(current: ExistingMember, input: MemberInput): Values {
  const pick = <T>(next: T | null | undefined, now: T | null) => (next === null || next === undefined ? now : next);
  return {
    fullName: current.activated ? current.fullName : input.fullName,
    birthDate: current.activated ? current.birthDate : input.birthDate,
    email: pick(input.email, current.email),
    phone: pick(input.phone, current.phone),
    validUntil: input.kind === "student" ? pick(input.validUntil, current.validUntil) : null,
    enrollmentCode: input.kind === "student" ? pick(input.enrollmentCode, current.enrollmentCode) : current.enrollmentCode,
    course: input.kind === "student" ? pick(input.course, current.course) : current.course,
    classGroup: input.kind === "student" ? pick(input.classGroup, current.classGroup) : current.classGroup,
    jobTitle: input.kind === "employee" ? pick(input.jobTitle, current.jobTitle) : current.jobTitle,
    department: input.kind === "employee" ? pick(input.department, current.department) : current.department,
  };
}

const CHANGE_LABELS: ReadonlyArray<{ key: keyof Values; label: string; hidden?: boolean; date?: boolean }> = [
  { key: "fullName", label: "Nome" }, { key: "birthDate", label: "Nascimento", date: true }, { key: "email", label: "E-mail", hidden: true },
  { key: "phone", label: "Telefone", hidden: true }, { key: "validUntil", label: "Validade", date: true }, { key: "enrollmentCode", label: "Matrícula" },
  { key: "course", label: "Curso" }, { key: "classGroup", label: "Turma" }, { key: "jobTitle", label: "Cargo" }, { key: "department", label: "Setor" },
];

const shortDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : null);

/** What an update changes, for the preview. E-mail and phone only say "changed". */
export function describeChanges(current: ExistingMember, next: Values): FieldChange[] {
  return CHANGE_LABELS.filter((f) => current[f.key] !== next[f.key]).map((f) => {
    if (f.hidden) return { label: f.label, from: null, to: null };
    const show = (v: string | null) => (f.date ? shortDate(v) : v);
    return { label: f.label, from: show(current[f.key]), to: show(next[f.key]) };
  });
}

function sameValues(current: ExistingMember, next: Values): boolean {
  return (Object.keys(next) as Array<keyof Values>).every((k) => current[k] === next[k]);
}

export function planImport(input: {
  kind: RegistrableKind;
  mode: ImportMode;
  /** Opt-in: refresh the data of suspended members found in the file (they stay suspended). */
  updateSuspended: boolean;
  total: number;
  rows: readonly ValidRow[];
  errors: readonly LineError[];
  /** Adjustments already made while reading the file (repaired or dropped e-mails). */
  warnings?: readonly LineWarning[];
  snapshot: Snapshot;
  /** D143: the words of the messages. Missing reads as a school. */
  terms?: ClientTerms;
}): ImportPlan {
  const { kind, mode, rows, snapshot } = input;
  const t = input.terms ?? clientTerms(null);
  const errors: LineError[] = [...input.errors];
  const warnings: LineWarning[] = [...(input.warnings ?? [])];
  const creates: ValidRow[] = [];
  const updates: MemberChange[] = [];
  const suspendedInFile: Array<{ id: string; fullName: string; line: number }> = [];
  const suspendedUpdates: MemberChange[] = [];
  const guardianTargets: PlanGuardianTarget[] = [];
  const addTarget = (r: ValidRow, memberId: string | null, v: { fullName: string; birthDate: string; email: string | null }) => {
    if (r.guardians && r.guardians.length > 0) guardianTargets.push({ key: r.digest, line: r.line, studentName: v.fullName, memberId, birthDate: v.birthDate, ownEmail: v.email, drafts: r.guardians });
  };
  let unchanged = 0;
  let closed = 0;

  for (const original of rows) {
    let row = original;
    const name = row.input.fullName;
    const current = snapshot.byDigest.get(row.digest);
    const owner = row.input.email ? snapshot.emailOwners.get(row.input.email) : undefined;
    if (owner !== undefined && owner !== current?.id) {
      // The e-mail is unique per school; the person still imports and can activate with a code.
      warnings.push({ line: row.line, name, message: `E-mail ${row.input.email} já é usado por outro cadastro da ${t.org}. Importado sem e-mail.` });
      row = { ...row, input: { ...row.input, email: null } };
    }
    if (!current) {
      creates.push(row);
      addTarget(row, null, row.input);
      continue;
    }
    if (current.kind !== kind) {
      // D49: a role conflict is rejected, never converted.
      errors.push({ line: row.line, name, field: "cpf", message: `Este CPF já está cadastrado como ${memberKindWord(t, current.kind)} nesta ${t.org}.` });
      continue;
    }
    if (CLOSED.includes(current.status)) {
      closed += 1; // closed links are never reopened by an import
      continue;
    }
    const values = mergeValues(current, row.input);
    addTarget(row, current.id, values);
    if (current.activated && (current.fullName !== row.input.fullName || current.birthDate !== row.input.birthDate) && (current.status === "active" || input.updateSuspended)) {
      warnings.push({ line: row.line, name, message: "Nome/data de nascimento diferentes ignorados: a pessoa já ativou a conta e pede a correção pelo app." });
    }
    const change = { id: current.id, line: row.line, values, fullName: values.fullName, cpfMasked: maskCpf(row.input.cpf), changes: describeChanges(current, values) };
    if (current.status === "suspended") {
      suspendedInFile.push({ id: current.id, fullName: current.fullName, line: row.line });
      if (input.updateSuspended && !sameValues(current, values)) suspendedUpdates.push(change);
    } else if (sameValues(current, values)) unchanged += 1;
    else updates.push(change);
  }

  const suspensions = mode === "full_sync" && kind === "student" ? snapshot.missingActive : [];
  const activeAfter = snapshot.activeCount - suspensions.length + creates.length;
  errors.sort((a, b) => a.line - b.line);
  warnings.sort((a, b) => a.line - b.line);
  const changes = creates.length + updates.length + suspendedUpdates.length + suspensions.length;
  const blocked = mode === "full_sync" && errors.length > 0 ? "errors_in_full_sync"
    : activeAfter > snapshot.memberLimit && creates.length > 0 ? "over_limit"
    : changes === 0 ? "nothing_to_do"
    : null;

  return { total: input.total, creates, updates, suspendedInFile, suspendedUpdates, unchanged, closed, suspensions, errors, warnings, guardianTargets, activeAfter, memberLimit: snapshot.memberLimit, blocked };
}

/**
 * D135: a file whose members are all unchanged is not "nothing to do" when it still links guardians
 * (siblings added to an existing roster). Every other block stays.
 */
export function withGuardianWork(plan: ImportPlan, links: number): ImportPlan {
  return plan.blocked === "nothing_to_do" && links > 0 ? { ...plan, blocked: null } : plan;
}
