import { buildRawRows, binaryKindOf, decodeCsv, guessMapping, IMPORT_FIELDS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, missingRequired, parseCsv, type ImportField } from "../domain/csv";
import { maskCpf, onlyDigits, parseCpf } from "@/shared/domain/cpf";
import { canonicalEmail } from "@/shared/domain/email";
import { repairEmail } from "../domain/email-repair";
import { MAX_GUARDIAN_EMAILS, readGuardianCells } from "../domain/import-guardians";
import type { LineError, LineWarning, ValidRow } from "../domain/import-plan";
import { defaultStudentValidUntil, memberInput, type RegistrableKind } from "../domain/member";

export type ReadOutcome =
  | { ok: true; total: number; rows: ValidRow[]; errors: LineError[]; warnings: LineWarning[] }
  | { ok: false; message: string };

const BINARY_MESSAGE: Record<string, string> = {
  xlsx: "Este arquivo é uma planilha do Excel (.xlsx). No Excel, use “Salvar como” → “CSV (separado por vírgulas)” e envie de novo.",
  xls: "Este arquivo é uma planilha antiga do Excel (.xls). Salve como CSV e envie de novo.",
  pdf: "Este arquivo é um PDF. Envie a planilha salva como CSV.",
  binary: "O arquivo não parece ser um CSV. Salve a planilha como CSV e envie de novo.",
};

/**
 * File → validated rows. Each row goes through the same `memberInput` as a single registration; a
 * CPF repeated inside the file is an error on the later line. The e-mail is optional, so it never
 * fails a row: a repairable one is fixed, an invalid or repeated one is dropped, each with a
 * warning. Students may name up to two guardians per line (D135): those never fail a row either, and
 * a file with more than MAX_GUARDIAN_EMAILS distinct guardian e-mails is refused whole. Fatal problems (not a CSV, too big, a required column missing) stop here with one message.
 */
export function readImport(kind: RegistrableKind, bytes: Uint8Array, today: string, digestCpf: (cpf: string) => string): ReadOutcome {
  if (bytes.byteLength === 0) return { ok: false, message: "O arquivo está vazio." };
  if (bytes.byteLength > MAX_IMPORT_BYTES) return { ok: false, message: "O arquivo passa de 2 MB. Divida a planilha em partes." };
  const binary = binaryKindOf(bytes);
  if (binary) return { ok: false, message: BINARY_MESSAGE[binary]! };

  const table = parseCsv(decodeCsv(bytes));
  const mapping = guessMapping(table[0] ?? [], kind);
  const missing = missingRequired(mapping, kind);
  if (missing.length > 0) {
    return { ok: false, message: `Não encontramos a coluna ${missing.map((f) => `“${f.label}”`).join(", ")} no cabeçalho. Use o modelo para ver os nomes aceitos.` };
  }
  const raw = buildRawRows(table, mapping);
  if (raw.length === 0) return { ok: false, message: "A planilha não tem nenhuma linha preenchida abaixo do cabeçalho." };
  if (raw.length > MAX_IMPORT_ROWS[kind]) {
    return { ok: false, message: `A planilha tem ${raw.length} linhas; o máximo por arquivo é ${MAX_IMPORT_ROWS[kind]}. Divida em partes.` };
  }

  const schema = memberInput(today, { validUntilRequired: false });
  const blank = Object.fromEntries(IMPORT_FIELDS[kind].map((f) => [f.key, ""])) as Record<ImportField, string>;
  const rows: ValidRow[] = [];
  const errors: LineError[] = [];
  const warnings: LineWarning[] = [];
  const seenCpf = new Map<string, number>();
  const seenEmail = new Map<string, number>();
  const guardianEmails = new Set<string>();

  for (const { line, values } of raw) {
    const name = values.fullName?.trim() || undefined;
    const notes: string[] = [];
    const email = cleanEmail(values.email ?? "", notes);
    const cpf = padCpf(values.cpf ?? "", notes);
    const parsed = schema.safeParse({ ...blank, ...values, cpf, email, kind });
    if (!parsed.success) {
      const byField = new Map<string, string>();
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (!byField.has(field)) byField.set(field, field === "cpf" ? cpfMessage(values.cpf ?? "") : issue.message);
      }
      for (const [field, message] of byField) errors.push({ line, name, field: field || null, message });
      continue;
    }
    let input = parsed.data;
    const digest = digestCpf(input.cpf);
    const firstCpf = seenCpf.get(digest);
    if (firstCpf !== undefined) {
      errors.push({ line, name, field: "cpf", message: `CPF repetido na planilha (já aparece na linha ${firstCpf}).` });
      continue;
    }
    const firstEmail = input.email ? seenEmail.get(input.email) : undefined;
    if (firstEmail !== undefined) {
      // Siblings often share a parent's address; only the first line keeps it.
      notes.push(`E-mail ${input.email} repetido: já está na linha ${firstEmail}. Importado sem e-mail.`);
      input = { ...input, email: null };
    }
    seenCpf.set(digest, line);
    if (input.email) seenEmail.set(input.email, line);
    const guardians = kind === "student" ? readGuardianCells(values, notes) : [];
    for (const g of guardians) guardianEmails.add(canonicalEmail(g.email));
    for (const message of notes) warnings.push({ line, name, message });
    const createValidUntil = input.kind === "student" && input.validUntil === null ? defaultStudentValidUntil(today) : undefined;
    rows.push({ line, digest, input, ...(createValidUntil ? { createValidUntil } : {}), ...(guardians.length > 0 ? { guardians } : {}) });
  }
  if (guardianEmails.size > MAX_GUARDIAN_EMAILS) {
    return { ok: false, message: `A planilha tem ${guardianEmails.size} e-mails de responsáveis diferentes; o máximo por arquivo é ${MAX_GUARDIAN_EMAILS}. Divida em partes.` };
  }
  return { ok: true, total: raw.length, rows, errors, warnings };
}

/** Repairs the e-mail cell when it can; otherwise drops it. What happened goes to `notes`. */
function cleanEmail(cell: string, notes: string[]): string {
  const typed = cell.trim();
  if (typed === "") return "";
  const fixed = repairEmail(typed);
  if (!fixed) {
    notes.push(`E-mail inválido ignorado: ${typed}. A pessoa pode ativar por código.`);
    return "";
  }
  if (fixed.repaired) notes.push(`E-mail corrigido de ${typed} para ${fixed.email}.`);
  return fixed.email;
}

/**
 * Excel stores a CPF typed as a number and drops its leading zeros (012.345.678-90 → 12345678090).
 * A 9- or 10-digit cell is left-padded only when the check digits then confirm it.
 */
function padCpf(cell: string, notes: string[]): string {
  const digits = onlyDigits(cell);
  if (digits.length < 9 || digits.length > 10) return cell;
  const padded = digits.padStart(11, "0");
  if (!parseCpf(padded)) return cell;
  notes.push(`CPF completado com zero à esquerda: ${maskCpf(padded)}.`);
  return padded;
}

/** Never echoes a full CPF: the preview is shown on screen. */
function cpfMessage(cell: string): string {
  const digits = onlyDigits(cell);
  if (digits === "") return "CPF em branco. O CPF identifica a pessoa.";
  if (digits.length !== 11) return `CPF inválido: tem ${digits.length} dígitos e precisa de 11.`;
  return `CPF inválido: ${maskCpf(digits)} não confere.`;
}
