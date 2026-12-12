import { z } from "zod";
import { EMPTY_GUARDIAN_PLAN, guardianCounts, maskedGuardiansByLine, planGuardians, type GuardianPlan } from "@/modules/guardianship";
import { RATE_LIMITS } from "@/modules/security";
import { clientTerms } from "@/shared/domain/client-terms";
import { maskCpf } from "@/shared/domain/cpf";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { failedLines, planImport, withGuardianWork, type FieldChange, type ImportPlan, type LineWarning } from "../domain/import-plan";
import { REGISTRABLE_KINDS } from "../domain/member";
import { readImport, type ReadOutcome } from "./import-rows";
import type { ImportGuardianApply, ImportRequestMeta, MembershipActor, MembershipDeps } from "./ports";
import { throttle } from "./throttle";

export const TOKEN_TTL_MS = 30 * 60 * 1000;
const ROWS_SHOWN = 200;
const SUSPENDED_SAMPLE = 10;
const IMPORT_RULES = { account: RATE_LIMITS.memberImportAccount, school: RATE_LIMITS.memberImportSchool };

const requestInput = z
  .object({
    kind: z.enum(REGISTRABLE_KINDS, { error: "Escolha alunos ou funcionários." }),
    mode: z.enum(["upsert", "full_sync"], { error: "Escolha como importar." }),
    filename: z.string().trim().max(200).transform((v) => v.replace(/[^\p{L}\p{N} ._()-]+/gu, "_") || "planilha.csv"),
    // Explicit opt-in only: an unchecked box (absent field) means "leave suspended members alone".
    updateSuspended: z.string().transform((v) => v === "on" || v === "true"),
  })
  // D49/US3.3: an employee roster is never synced — a partial file would dismiss the whole staff.
  .refine((r) => r.kind === "student" || r.mode === "upsert", { path: ["mode"], message: "Funcionários só podem ser importados no modo “atualizar e incluir”." });

export interface ImportRequest {
  kind: string;
  mode: string;
  filename: string;
  updateSuspended: string;
  bytes: Uint8Array;
}

/** One person in the "who will be created / updated" lists. Masked CPF only, nothing else sensitive. */
export interface ImportPerson {
  line: number;
  name: string;
  cpf: string;
  /** Turma and curso (students) or cargo and setor (employees). */
  group: string | null;
  changes: FieldChange[];
  /** D135: the guardians this line links, masked (`ma***@gmail.com`). Never the full address. */
  guardians: string[];
}

/** All the problems of one line, so the school fixes the row once. */
export interface ImportErrorLine {
  line: number;
  name: string | null;
  issues: Array<{ field: string | null; message: string }>;
}

export interface ImportSummary {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  /** Suspended members found in the file: never reactivated; listed for manual review. */
  suspendedInFile: number;
  suspendedInFileSample: string[];
  /** Of those, how many had their data refreshed (only with the explicit opt-in). */
  suspendedUpdated: number;
  closed: number;
  suspended: number;
  /** Distinct lines with an error (not the number of problems). */
  failed: number;
  activeAfter: number;
  memberLimit: number;
  blocked: ImportPlan["blocked"];
  /** First names of who a full sync would suspend, so the school sees them before applying. */
  suspendedSample: string[];
  errors: ImportErrorLine[];
  errorsTruncated: boolean;
  warnings: LineWarning[];
  warningsTotal: number;
  createdList: ImportPerson[];
  updatedList: ImportPerson[];
  /** True when a list above was cut at 200 rows. */
  listsTruncated: boolean;
  /** D135: links to make, distinct guardians linked to an existing account or invited, and links that could not be written. */
  guardians: { links: number; toExisting: number; toInvite: number; skipped: number };
}

function groupErrors(errors: ImportPlan["errors"]): ImportErrorLine[] {
  const byLine = new Map<number, ImportErrorLine>();
  for (const e of errors) {
    const entry = byLine.get(e.line) ?? { line: e.line, name: e.name ?? null, issues: [] };
    entry.issues.push({ field: e.field, message: e.message });
    byLine.set(e.line, entry);
  }
  return [...byLine.values()];
}

const joinGroup = (...parts: Array<string | null>) => parts.filter(Boolean).join(" · ") || null;

export function summarize(plan: ImportPlan, guardianPlan: GuardianPlan = EMPTY_GUARDIAN_PLAN, guardianSkipped = 0): ImportSummary {
  const errorLines = groupErrors(plan.errors);
  const masked = maskedGuardiansByLine(guardianPlan);
  const warnings = guardianPlan.warnings.length === 0 ? plan.warnings : [...plan.warnings, ...guardianPlan.warnings].sort((a, b) => a.line - b.line);
  return {
    total: plan.total, created: plan.creates.length, updated: plan.updates.length,
    suspendedInFile: plan.suspendedInFile.length, suspendedInFileSample: plan.suspendedInFile.slice(0, SUSPENDED_SAMPLE).map((s) => s.fullName),
    suspendedUpdated: plan.suspendedUpdates.length,
    unchanged: plan.unchanged, closed: plan.closed, suspended: plan.suspensions.length, failed: failedLines(plan.errors),
    activeAfter: plan.activeAfter, memberLimit: plan.memberLimit, blocked: plan.blocked,
    suspendedSample: plan.suspensions.slice(0, SUSPENDED_SAMPLE).map((s) => s.fullName),
    errors: errorLines.slice(0, ROWS_SHOWN), errorsTruncated: errorLines.length > ROWS_SHOWN,
    warnings: warnings.slice(0, ROWS_SHOWN), warningsTotal: warnings.length,
    guardians: { ...guardianCounts(guardianPlan), skipped: guardianSkipped },
    createdList: plan.creates.slice(0, ROWS_SHOWN).map((r) => ({
      line: r.line, name: r.input.fullName, cpf: maskCpf(r.input.cpf), changes: [], guardians: masked.get(r.line) ?? [],
      group: r.input.kind === "student" ? joinGroup(r.input.classGroup, r.input.course) : joinGroup(r.input.jobTitle, r.input.department),
    })),
    updatedList: plan.updates.slice(0, ROWS_SHOWN).map((c) => ({
      line: c.line, name: c.fullName, cpf: c.cpfMasked, changes: c.changes, guardians: masked.get(c.line) ?? [],
      group: c.values.classGroup || c.values.course ? joinGroup(c.values.classGroup, c.values.course) : joinGroup(c.values.jobTitle, c.values.department),
    })),
    listsTruncated: plan.creates.length > ROWS_SHOWN || plan.updates.length > ROWS_SHOWN,
  };
}

type Prepared =
  | { failure: Result<never> }
  | { schoolId: string; meta: ImportRequestMeta; read: Extract<ReadOutcome, { ok: true }>; fingerprint: string };

async function prepare(deps: MembershipDeps, actor: MembershipActor, request: ImportRequest): Promise<Prepared> {
  const schoolId = actor.schoolId;
  if (!schoolId) return { failure: fail("FORBIDDEN") };
  const parsed = requestInput.safeParse(request);
  if (!parsed.success) return { failure: failFromZod(parsed.error) };
  const limited = await throttle(deps, { ...actor, schoolId }, IMPORT_RULES, "member_import");
  if (limited) return { failure: limited };
  const today = await deps.store.schoolToday(schoolId, actor);
  if (!today) return { failure: fail("FORBIDDEN") };
  const read = readImport(parsed.data.kind, request.bytes, today, (cpf) => deps.cpf.digest(cpf));
  if (!read.ok) return { failure: fail("VALIDATION_FAILED", { message: read.message, fields: { file: [read.message] } }) };
  // Everything that changes what apply would write is bound into the dry-run token.
  const fingerprint = [schoolId, actor.accountId, parsed.data.kind, parsed.data.mode, parsed.data.updateSuspended ? "upd" : "keep", deps.hash(request.bytes)].join("|");
  return { schoolId, meta: { ...parsed.data, total: read.total }, read, fingerprint };
}

/**
 * US3.3 dry run: the full plan (counts, errors per line, who a full sync suspends) and, when it can
 * be applied, a token bound to this exact file, school, account, kind and mode for 30 minutes.
 */
export async function previewImport(deps: MembershipDeps, actor: MembershipActor, request: ImportRequest): Promise<Result<{ summary: ImportSummary; token: string | null }>> {
  const prepared = await prepare(deps, actor, request);
  if ("failure" in prepared) return prepared.failure;
  const { schoolId, meta, read, fingerprint } = prepared;
  const snapshot = await deps.imports.snapshot(schoolId, meta.kind, meta.mode, read.rows, actor);
  const { plan, guardianPlan } = await planWithGuardians(deps, actor, schoolId, planImport({ kind: meta.kind, mode: meta.mode, updateSuspended: meta.updateSuspended, total: read.total, rows: read.rows, errors: read.errors, warnings: read.warnings, snapshot, terms: clientTerms(actor.clientKind) }));
  const token = plan.blocked ? null : deps.tokens.sign(`${fingerprint}|${deps.now() + TOKEN_TTL_MS}`);
  return ok({ summary: summarize(plan, guardianPlan), token });
}

/**
 * D135: the guardians the file would link, planned against the accounts and links that exist now.
 * A file with guardians but no guardian port (tests) plans none. A file that only adds guardians to
 * unchanged members is not "nothing to do".
 */
async function planWithGuardians(deps: MembershipDeps, actor: MembershipActor, schoolId: string, first: ImportPlan): Promise<{ plan: ImportPlan; guardianPlan: GuardianPlan }> {
  if (!deps.guardians || first.guardianTargets.length === 0) return { plan: first, guardianPlan: EMPTY_GUARDIAN_PLAN };
  const memberIds = [...new Set(first.guardianTargets.flatMap((t) => (t.memberId ? [t.memberId] : [])))];
  const emails = [...new Set(first.guardianTargets.flatMap((t) => t.drafts.map((d) => d.email)))];
  const facts = await deps.guardians.facts(schoolId, memberIds, emails, actor.accountId);
  const guardianPlan = planGuardians(first.guardianTargets, facts, { demo: deps.guardians.demo });
  return { plan: withGuardianWork(first, guardianPlan.links.length), guardianPlan };
}

/** Auth users for the guardian addresses that have no account yet; they exist before the transaction, which only links them. */
async function prepareGuardianAccounts(deps: MembershipDeps, actor: MembershipActor, schoolId: string, meta: ImportRequestMeta, read: Extract<ReadOutcome, { ok: true }>): Promise<ImportGuardianApply | undefined> {
  if (!deps.guardians || !read.rows.some((r) => r.guardians?.length)) return undefined;
  const snapshot = await deps.imports.snapshot(schoolId, meta.kind, meta.mode, read.rows, actor);
  const { plan, guardianPlan } = await planWithGuardians(deps, actor, schoolId, planImport({ kind: meta.kind, mode: meta.mode, updateSuspended: meta.updateSuspended, total: read.total, rows: read.rows, errors: read.errors, snapshot, terms: clientTerms(actor.clientKind) }));
  const missing = plan.blocked ? [] : guardianPlan.accounts.filter((a) => a.accountId === null);
  const accountIds = missing.length === 0 ? new Map<string, string>() : await deps.guardians.ensureAccounts(missing.map((a) => ({ key: a.key, email: a.email, name: a.name })));
  return { accountIds, demo: deps.guardians.demo };
}

/**
 * US3.3 apply: only after a dry run of the same file (token), re-planned inside the transaction so
 * a change since the preview can never slip through. Blocked plans write nothing.
 */
export async function applyImport(deps: MembershipDeps, actor: MembershipActor, request: ImportRequest & { token: string }): Promise<Result<{ summary: ImportSummary; jobId: string }>> {
  const prepared = await prepare(deps, actor, request);
  if ("failure" in prepared) return prepared.failure;
  const { schoolId, meta, read, fingerprint } = prepared;

  const signed = deps.tokens.verify(request.token);
  const expiresAt = Number(signed?.slice(signed.lastIndexOf("|") + 1));
  if (!signed || signed.slice(0, signed.lastIndexOf("|")) !== fingerprint || !(expiresAt > deps.now())) {
    return fail("PRECONDITION_FAILED", { message: "Confira a revisão deste arquivo antes de importar. Se você trocou o arquivo ou passou mais de 30 minutos, faça a revisão de novo." });
  }

  const sealed = new Map(read.rows.map((r) => [r.digest, deps.cpf.seal(r.input.cpf)]));
  const guardians = await prepareGuardianAccounts(deps, actor, schoolId, meta, read);
  const { plan, jobId, guardianPlan, guardianSkipped } = await deps.imports.apply(schoolId, meta, read.rows, read.errors, sealed, actor, guardians);
  if (!jobId) {
    return fail("PRECONDITION_FAILED", {
      message: plan.blocked === "over_limit" ? "A importação passaria do limite de membros do plano. Nada foi gravado."
        : plan.blocked === "errors_in_full_sync" ? "A sincronização total não roda com erros na planilha. Corrija as linhas e faça a revisão de novo. Nada foi gravado."
        : "Os cadastros mudaram desde a revisão e não há mais nada a importar. Nada foi gravado.",
    });
  }
  // The store re-plans without the reading step, so the warnings found there are added back.
  if (guardians) deps.guardians?.deliverSoon(); // the invites and notices queued by this import
  return ok({ summary: summarize({ ...plan, warnings: [...read.warnings, ...plan.warnings].sort((a, b) => a.line - b.line) }, guardianPlan, guardianSkipped ?? 0), jobId });
}
