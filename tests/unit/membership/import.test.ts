import { describe, expect, it, vi } from "vitest";
import { readImport } from "@/modules/membership/application/import-rows";
import { applyImport, previewImport, summarize } from "@/modules/membership/application/imports";
import type { MembershipDeps } from "@/modules/membership/application/ports";
import { binaryKindOf, buildRawRows, decodeCsv, detectDelimiter, guessMapping, IMPORT_FIELDS, IMPORT_TEMPLATE, normalizeDate, parseCsv } from "@/modules/membership/domain/csv";
import { failedLines, planImport, type ExistingMember, type Snapshot, type ValidRow } from "@/modules/membership/domain/import-plan";
import { memberInput } from "@/modules/membership/domain/member";

const TODAY = "2026-09-29";
const SCHOOL = "22222222-2222-4222-8222-222222222222";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const enc = (s: string) => new TextEncoder().encode(s);

/** A valid CPF from 9 base digits (check digits computed). */
function cpf(base: number): string {
  const d = String(100_000_000 + base * 7_919).slice(0, 9).split("").map(Number);
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((acc, n, i) => acc + n * (len + 1 - i), 0);
    const rest = (sum * 10) % 11;
    d.push(rest === 10 ? 0 : rest);
  }
  return d.join("");
}
const digestOf = (c: string) => `dg-${c}`;

describe("CSV reading (ported from v2)", () => {
  it("reads `;` with quotes, escaped quotes, CRLF and BOM; detects `,` and tab; keeps line breaks inside quotes", () => {
    expect(parseCsv('﻿nome;cpf\r\n"Silva; Maria";123\r\n"Diz ""oi""";456\r\n')).toEqual([["nome", "cpf"], ["Silva; Maria", "123"], ['Diz "oi"', "456"]]);
    expect(detectDelimiter("nome,cpf\nAna,1")).toBe(",");
    expect(detectDelimiter("nome\tcpf\nAna\t1")).toBe("\t");
    expect(detectDelimiter("nome")).toBe(";");
    expect(parseCsv('nome,obs\nAna,"linha 1\nlinha 2"\n')).toEqual([["nome", "obs"], ["Ana", "linha 1\nlinha 2"]]);
  });

  it("decodes Excel pt-BR (Windows-1252) and UTF-8, and spots files that are not CSV", () => {
    expect(decodeCsv(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]))).toBe("José");
    expect(decodeCsv(enc("José"))).toBe("José");
    expect(binaryKindOf(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1]))).toBe("xlsx");
    expect(binaryKindOf(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe("pdf");
    expect(binaryKindOf(new Uint8Array([0x61, 0x00, 0x62]))).toBe("binary");
    expect(binaryKindOf(enc("nome;cpf"))).toBeNull();
  });

  it("maps the office's headers (accents, case, notes) and the whole template of both kinds", () => {
    expect(guessMapping(["Nome do Aluno", "CPF", "Data de Nascimento (dd/mm/aaaa)", "E-mail", "Turma", "Celular"], "student"))
      .toEqual({ fullName: 0, cpf: 1, birthDate: 2, email: 3, classGroup: 4, phone: 5 });
    for (const kind of ["student", "employee"] as const) {
      const mapping = guessMapping(parseCsv(IMPORT_TEMPLATE[kind])[0] ?? [], kind);
      expect(IMPORT_FIELDS[kind].filter((f) => mapping[f.key] === undefined).map((f) => f.label), kind).toEqual([]);
    }
  });

  it("normalizes dates without guessing two-digit years; rows keep the sheet line, skip blanks and cap cells", () => {
    expect(normalizeDate("4-3-2004")).toBe("2004-03-04");
    expect(normalizeDate("2004-03-14 00:00:00")).toBe("2004-03-14");
    expect(normalizeDate("14/03/04")).toBe("14/03/04");
    const rows = buildRawRows([["nome", "cpf"], ["Ana", "1"], ["", " "], ["x".repeat(500), "2"]], { fullName: 0, cpf: 1 });
    expect(rows).toEqual([{ line: 2, values: { fullName: "Ana", cpf: "1" } }, { line: 4, values: { fullName: "x".repeat(200), cpf: "2" } }]);
  });
});

describe("readImport", () => {
  const sheet = (lines: string[]) => enc(["nome;cpf;nascimento;email", ...lines].join("\n"));

  it("a student without validity in the sheet is not an error: a NEW card gets the end of the school year (D138); a given date is kept", () => {
    const withValidity = enc(["nome;cpf;nascimento;validade", `Ana Souza;${cpf(5)};14/03/2008;`, `Bia Souza;${cpf(6)};14/03/2008;31/12/2027`].join(String.fromCharCode(10)));
    const out = readImport("student", withValidity, TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.errors).toEqual([]);
    expect(out.rows.map((r) => [r.input.kind === "student" ? r.input.validUntil : "x", r.createValidUntil])).toEqual([[null, "2026-12-31"], ["2027-12-31", undefined]]);
  });

  it("validates each row with the registration schema and reports errors by line and field", () => {
    const out = readImport("student", sheet([`Ana Souza;${cpf(123)};14/03/2008;`, "Bi;111.111.111-11;31/02/2008;x"]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.total).toBe(2);
    expect(out.rows.map((r) => r.line)).toEqual([2]);
    expect(out.errors.map((e) => `${e.line}:${e.field}`)).toEqual(["3:fullName", "3:cpf", "3:birthDate"]);
    expect(out.errors[0]).toMatchObject({ name: "Bi" });
  });

  it("an invalid e-mail never fails the row: it imports without e-mail and a warning says so", () => {
    const out = readImport("student", sheet([`Ana Souza;${cpf(5)};14/03/2008;ana arroba`]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.errors).toEqual([]);
    expect(out.rows[0]!.input.email).toBeNull();
    expect(out.warnings).toEqual([{ line: 2, name: "Ana Souza", message: "E-mail inválido ignorado: ana arroba. A pessoa pode ativar por código." }]);
  });

  it("repairs the dot Excel swallowed and warns about the correction", () => {
    const out = readImport("student", sheet([`Ana Souza;${cpf(5)};14/03/2008;ana@gmailcom`]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.rows[0]!.input.email).toBe("ana@gmail.com");
    expect(out.warnings.map((w) => w.message)).toEqual(["E-mail corrigido de ana@gmailcom para ana@gmail.com."]);
  });

  it("restores the leading zero Excel dropped only when the check digits confirm the CPF", () => {
    const out = readImport("student", sheet([`Ana Souza;3391619147;14/03/2008;`, `Bia Souza;3391619148;14/03/2008;`]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.rows.map((r) => r.input.cpf)).toEqual(["03391619147"]);
    expect(out.warnings.map((w) => w.message)).toEqual(["CPF completado com zero à esquerda: ***.916.191-**."]);
    expect(out.errors.map((e) => e.line)).toEqual([3]);
  });

  it("CPF messages: blank, invalid (masked, never whole), repeated line", () => {
    const out = readImport("student", sheet([`Ana Souza;;14/03/2008;`, `Bia Souza;755349.401-16;14/03/2008;`, `Caio Souza;12345;14/03/2008;`]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.errors.map((e) => e.message)).toEqual([
      "CPF em branco. O CPF identifica a pessoa.",
      "CPF inválido: ***.349.401-** não confere.",
      "CPF inválido: tem 5 dígitos e precisa de 11.",
    ]);
    expect(out.errors.map((e) => e.message).join()).not.toContain("755349");
  });

  it("counts lines, not problems: a line with two bad fields is one failed line", () => {
    const out = readImport("student", sheet([`Ana Souza;${cpf(1)};14/03/2008;`, "Bi;;31/02/2008;"]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.errors.length).toBe(3);
    expect(failedLines(out.errors)).toBe(1);
    const plan = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: out.total, rows: out.rows, errors: out.errors, snapshot: { byDigest: new Map(), emailOwners: new Map(), missingActive: [], activeCount: 0, memberLimit: 10 } });
    const summary = summarize(plan);
    expect(summary.failed).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]!.issues).toHaveLength(3);
    expect(summary.created + summary.updated + summary.unchanged + summary.closed + summary.suspendedInFile + summary.failed).toBe(summary.total);
  });

  it("a CPF repeated in the file is an error on the later line; a repeated e-mail only a warning (siblings)", () => {
    const out = readImport("student", sheet([`Ana Souza;${cpf(1)};14/03/2008;a@x.com`, `Ana Clone;${cpf(1)};14/03/2008;`, `Caio Lima;${cpf(2)};14/03/2008;A@X.com`]), TODAY, digestOf);
    if (!out.ok) throw new Error(out.message);
    expect(out.errors).toEqual([{ line: 3, name: "Ana Clone", field: "cpf", message: expect.stringContaining("linha 2") }]);
    expect(out.rows.map((r) => [r.line, r.input.email])).toEqual([[2, "a@x.com"], [4, null]]);
    expect(out.warnings).toEqual([{ line: 4, name: "Caio Lima", message: expect.stringContaining("linha 2") }]);
  });

  it("stops with one message for an xlsx, a missing required column, an empty sheet or too many rows", () => {
    expect(readImport("student", new Uint8Array([0x50, 0x4b, 0x03, 0x04]), TODAY, digestOf)).toMatchObject({ ok: false, message: expect.stringContaining("Excel") });
    expect(readImport("student", enc("nome;email\nAna;a@x.com"), TODAY, digestOf)).toMatchObject({ ok: false, message: expect.stringContaining("CPF") });
    expect(readImport("student", enc("nome;cpf;nascimento\n"), TODAY, digestOf)).toMatchObject({ ok: false });
    const many = enc(["nome;cpf;nascimento", ...Array.from({ length: 1001 }, () => "a;b;c")].join("\n"));
    expect(readImport("employee", many, TODAY, digestOf)).toMatchObject({ ok: false, message: expect.stringContaining("1000") });
  });
});

describe("planImport", () => {
  const schema = memberInput(TODAY, { validUntilRequired: false });
  const row = (line: number, base: number, extra: Record<string, string> = {}): ValidRow => {
    const input = schema.parse({ kind: "student", fullName: `Pessoa ${line}`, cpf: cpf(base), birthDate: "2008-03-14", email: "", phone: "", enrollmentCode: "", course: "", classGroup: "", validUntil: "", ...extra });
    return { line, digest: digestOf(input.cpf), input };
  };
  const existing = (r: ValidRow, over: Partial<ExistingMember> = {}): ExistingMember => ({
    id: `id-${r.line}`, kind: "student", status: "active", fullName: r.input.fullName, birthDate: r.input.birthDate, email: null, phone: null,
    validUntil: null, enrollmentCode: null, course: "Direito", classGroup: null, jobTitle: null, department: null, activated: false, ...over,
  });
  const snap = (members: Array<[ValidRow, ExistingMember]>, over: Partial<Snapshot> = {}): Snapshot => ({
    byDigest: new Map(members.map(([r, m]) => [r.digest, m])), emailOwners: new Map(), missingActive: [], activeCount: members.length, memberLimit: 100, ...over,
  });

  it("classifies create / update / unchanged / suspended / closed / role conflict — empty cells never erase", () => {
    const [a, b, c, d, e, f] = [row(2, 1), row(3, 2, { course: "Letras" }), row(4, 3), row(5, 4), row(6, 5), row(7, 6)];
    const plan = planImport({
      kind: "student", updateSuspended: false, mode: "upsert", total: 6, rows: [a!, b!, c!, d!, e!, f!], errors: [],
      snapshot: snap([[b!, existing(b!)], [c!, existing(c!)], [d!, existing(d!, { status: "suspended" })], [e!, existing(e!, { status: "graduated" })], [f!, existing(f!, { kind: "employee" })]]),
    });
    expect(plan.creates.map((r) => r.line)).toEqual([2]);
    expect(plan.updates).toEqual([expect.objectContaining({ id: "id-3", values: expect.objectContaining({ course: "Letras" }) })]);
    expect(plan.unchanged).toBe(1); // row 4 kept course "Direito" although the cell was empty
    expect(plan.suspendedInFile).toEqual([{ id: "id-5", fullName: "Pessoa 5", line: 5 }]);
    expect(plan.suspendedUpdates).toEqual([]);
    expect(plan.closed).toBe(1);
    expect(plan.errors).toEqual([{ line: 7, name: "Pessoa 7", field: "cpf", message: expect.stringContaining("funcionário") }]);
    expect(plan.blocked).toBeNull();
  });

  it("an e-mail owned by another member of the school imports without e-mail, with a warning", () => {
    const r = row(2, 1, { email: "ana@x.com" });
    const plan = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 1, rows: [r], errors: [], snapshot: snap([], { emailOwners: new Map([["ana@x.com", "someone-else"]]) }) });
    expect(plan.errors).toEqual([]);
    expect(plan.creates[0]!.input.email).toBeNull();
    expect(plan.warnings).toEqual([{ line: 2, name: "Pessoa 2", message: expect.stringContaining("ana@x.com") }]);
  });

  it("name and birth date update for someone who has not activated; an activated person keeps them, with a warning", () => {
    const [a, b] = [row(2, 1), row(3, 2)];
    const renamed = (r: ValidRow) => ({ ...r, input: { ...r.input, fullName: "Nome Corrigido", birthDate: "2008-04-15" } });
    const plan = planImport({
      kind: "student", updateSuspended: false, mode: "upsert", total: 2, rows: [renamed(a!), renamed(b!)], errors: [],
      snapshot: snap([[a!, existing(a!)], [b!, existing(b!, { activated: true })]]),
    });
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]).toMatchObject({ id: "id-2", fullName: "Nome Corrigido", cpfMasked: expect.stringContaining("***") });
    expect(plan.updates[0]!.changes).toEqual([{ label: "Nome", from: "Pessoa 2", to: "Nome Corrigido" }, { label: "Nascimento", from: "14/03/2008", to: "15/04/2008" }]);
    expect(plan.unchanged).toBe(1);
    expect(plan.warnings).toEqual([{ line: 3, name: "Nome Corrigido", message: expect.stringContaining("já ativou a conta") }]);
  });

  it("describes changes without revealing e-mail or phone values", () => {
    const r = row(2, 1, { classGroup: "3B", email: "novo@x.com" });
    const plan = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 1, rows: [r], errors: [], snapshot: snap([[r, existing(r, { classGroup: "3A" })]]) });
    expect(plan.updates[0]!.changes).toEqual([{ label: "E-mail", from: null, to: null }, { label: "Turma", from: "3A", to: "3B" }]);
  });

  it("full sync suspends active students missing from the file, and any row error blocks it", () => {
    const r = row(2, 1);
    const missingActive = [{ id: "gone", fullName: "Quem Saiu" }];
    const plan = planImport({ kind: "student", updateSuspended: false, mode: "full_sync", total: 1, rows: [r], errors: [], snapshot: snap([[r, existing(r)]], { missingActive }) });
    expect(plan.suspensions).toEqual(missingActive);
    expect(plan.blocked).toBeNull();
    const withError = planImport({ kind: "student", updateSuspended: false, mode: "full_sync", total: 2, rows: [r], errors: [{ line: 3, field: "cpf", message: "x" }], snapshot: snap([[r, existing(r)]], { missingActive }) });
    expect(withError.blocked).toBe("errors_in_full_sync");
    const upsert = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 1, rows: [r], errors: [], snapshot: snap([[r, existing(r)]], { missingActive }) });
    expect(upsert.suspensions).toEqual([]);
  });

  it("an import never reactivates; with the explicit opt-in it refreshes a suspended member's data only", () => {
    const r = row(2, 1, { course: "Letras" });
    const snapshot = snap([[r, existing(r, { status: "suspended" })]]);
    const skipped = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 1, rows: [r], errors: [], snapshot });
    expect(skipped).toMatchObject({ suspendedUpdates: [], blocked: "nothing_to_do", activeAfter: 1 });
    const opted = planImport({ kind: "student", updateSuspended: true, mode: "upsert", total: 1, rows: [r], errors: [], snapshot });
    expect(opted.suspendedUpdates).toEqual([expect.objectContaining({ id: "id-2", values: expect.objectContaining({ course: "Letras" }) })]);
    expect(opted).toMatchObject({ blocked: null, activeAfter: 1 });
    expect(opted).not.toHaveProperty("reactivations");
  });

  it("the plan cap counts suspensions first, then creations", () => {
    const rows = [row(2, 1), row(3, 2)];
    const full = snap([], { activeCount: 99, memberLimit: 100 });
    expect(planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 2, rows, errors: [], snapshot: full }).blocked).toBe("over_limit");
    const freed = snap([], { activeCount: 99, memberLimit: 100, missingActive: [{ id: "x", fullName: "X" }] });
    expect(planImport({ kind: "student", updateSuspended: false, mode: "full_sync", total: 2, rows, errors: [], snapshot: freed })).toMatchObject({ blocked: null, activeAfter: 100 });
  });
});

describe("preview → apply (dry run required)", () => {
  const file = enc(`nome;cpf;nascimento\nAna Souza;${cpf(7)};14/03/2008`);
  const request = { kind: "student", mode: "upsert", updateSuspended: "", filename: "turma.csv", bytes: file };

  function deps(): MembershipDeps {
    const empty: Snapshot = { byDigest: new Map(), emailOwners: new Map(), missingActive: [], activeCount: 0, memberLimit: 10 };
    return {
      store: { schoolToday: vi.fn(async () => TODAY), holderByCpf: vi.fn(), insertMember: vi.fn(), setStatus: vi.fn(), revealCpf: vi.fn(), revealEmail: vi.fn() },
      cpf: { digest: digestOf, seal: (c) => `sealed-${c}`, open: (s) => s },
      limiter: { hit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })) },
      events: { record: vi.fn(async () => undefined) },
      imports: {
        snapshot: vi.fn(async () => empty),
        apply: vi.fn(async (_s, meta, rows, errors) => ({ plan: planImport({ kind: meta.kind, mode: meta.mode, updateSuspended: meta.updateSuspended, total: meta.total, rows, errors, snapshot: empty }), jobId: "job-1" })),
      },
      tokens: { sign: (v) => `signed:${v}`, verify: (t) => (t.startsWith("signed:") ? t.slice(7) : null) },
      codes: { issue: vi.fn() },
      codeCrypto: { generate: vi.fn(), digest: vi.fn() },
      requests: { create: vi.fn(), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn() },
      requestedValue: { seal: vi.fn(), open: vi.fn() },
      photos: { createDraft: vi.fn(), submit: vi.fn(), review: vi.fn(), viewable: vi.fn() },
      photoFiles: { put: vi.fn(), remove: vi.fn(), purgeRetired: vi.fn(async () => 0), discardDrafts: vi.fn(), discardHouseholdDrafts: vi.fn(), read: vi.fn() },
      images: { portrait: vi.fn() },
      newId: () => "66666666-6666-4666-8666-666666666666",
      hash: (b) => `h${b.byteLength}`,
      now: () => 1_000,
    };
  }

  it("the preview returns the plan and a token; apply with that token writes and returns the job", async () => {
    const d = deps();
    const preview = await previewImport(d, STAFF, request);
    if (!preview.success) throw new Error(preview.error.message);
    expect(preview.data.summary).toMatchObject({ created: 1, failed: 0 });
    expect(preview.data.token).toContain(SCHOOL);
    const applied = await applyImport(d, STAFF, { ...request, token: preview.data.token! });
    expect(applied).toMatchObject({ success: true, data: { jobId: "job-1", summary: { created: 1 } } });
    expect(vi.mocked(d.imports.apply).mock.calls[0]![4]).toEqual(new Map([[digestOf(cpf(7)), `sealed-${cpf(7)}`]]));
  });

  it("apply refuses a missing, forged, expired or other-file token without writing", async () => {
    const d = deps();
    const preview = await previewImport(d, STAFF, request);
    const token = preview.success ? preview.data.token! : "";
    const other = { ...request, bytes: enc(`nome;cpf;nascimento\nOutra Pessoa;${cpf(8)};14/03/2008\n`) };
    for (const attempt of [
      applyImport(d, STAFF, { ...request, token: "" }),
      applyImport(d, STAFF, { ...request, token: "forged" }),
      applyImport(d, STAFF, { ...other, token }),
      applyImport(d, STAFF, { ...request, mode: "full_sync", token }),
      applyImport(d, STAFF, { ...request, updateSuspended: "on", token }),
      applyImport({ ...d, now: () => 1_000 + 31 * 60 * 1000 }, STAFF, { ...request, token }),
    ]) {
      expect(await attempt).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });
    }
    expect(d.imports.apply).not.toHaveBeenCalled();
  });

  it("employees never full-sync, a profile without a school is refused, and imports are rate limited", async () => {
    expect(await previewImport(deps(), STAFF, { ...request, kind: "employee", mode: "full_sync" })).toMatchObject({ error: { code: "VALIDATION_FAILED", fields: { mode: expect.any(Array) } } });
    expect(await previewImport(deps(), { ...STAFF, schoolId: null }, request)).toMatchObject({ error: { code: "FORBIDDEN" } });
    const limited = deps();
    limited.limiter.hit = vi.fn(async () => ({ allowed: false, retryAfterSeconds: 60 }));
    expect(await previewImport(limited, STAFF, request)).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(limited.imports.snapshot).not.toHaveBeenCalled();
  });
});
