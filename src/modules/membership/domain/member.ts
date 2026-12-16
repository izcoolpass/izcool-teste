import { z } from "zod";
import { parseCpf } from "@/shared/domain/cpf";
import { addYears, parseBirthDate, parseCalendarDate } from "@/shared/domain/date";
import { parseBrPhone } from "@/shared/domain/phone";
import { singleLineText } from "@/shared/domain/text";

/** Card holders a school registers itself (dependents are requested by students, E5). */
export const REGISTRABLE_KINDS = ["student", "employee"] as const;
export type RegistrableKind = (typeof REGISTRABLE_KINDS)[number];

export const MEMBER_STATUSES = ["active", "suspended", "cancelled", "graduated", "dismissed"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/**
 * Lifecycle per kind. Closed links (cancelled, graduated, dismissed) never reopen (US3.3); an
 * employee's link ends with `dismissed`, never `graduated` (D48) — the DB checks mirror this.
 */
export const MEMBER_TRANSITIONS: Record<RegistrableKind, Record<MemberStatus, readonly MemberStatus[]>> = {
  student: {
    active: ["suspended", "cancelled", "graduated"],
    suspended: ["active", "cancelled", "graduated"],
    cancelled: [],
    graduated: [],
    dismissed: [],
  },
  employee: {
    active: ["suspended", "dismissed"],
    suspended: ["active", "dismissed"],
    cancelled: [],
    graduated: [],
    dismissed: [],
  },
};

export function canTransition(kind: RegistrableKind, from: MemberStatus, to: MemberStatus): boolean {
  return MEMBER_TRANSITIONS[kind][from].includes(to);
}

/** Statuses a list of this kind can be filtered by. */
export const STATUSES_BY_KIND: Record<RegistrableKind, readonly MemberStatus[]> = {
  student: ["active", "suspended", "cancelled", "graduated"],
  employee: ["active", "suspended", "dismissed"],
};

export const optionalText = (max: number) =>
  z
    .string()
    .transform(singleLineText)
    .pipe(z.string().max(max, `Use no máximo ${max} caracteres.`))
    .transform((v) => (v === "" ? null : v));

export const memberFields = (today: string) => ({
  fullName: z
    .string()
    .transform(singleLineText)
    .pipe(z.string().min(3, "Informe o nome completo.").max(120, "Use no máximo 120 caracteres.")),
  cpf: z.string().transform((v, ctx) => {
    const cpf = parseCpf(v);
    if (!cpf) ctx.addIssue({ code: "custom", message: "Informe um CPF válido." });
    return cpf ?? "";
  }),
  birthDate: z.string().transform((v, ctx) => {
    const date = parseBirthDate(v, today);
    if (!date) ctx.addIssue({ code: "custom", message: "Informe uma data de nascimento válida (dd/mm/aaaa)." });
    return date ?? "";
  }),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .transform((v, ctx) => {
      if (v === "") return null;
      if (!z.email().safeParse(v).success) ctx.addIssue({ code: "custom", message: "Informe um e-mail válido." });
      return v;
    }),
  phone: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const phone = parseBrPhone(v);
      if (!phone) ctx.addIssue({ code: "custom", message: "Informe um telefone com DDD." });
      return phone;
    }),
});

/** D138: the suggested validity of a student card, the last day of the school year (31/12), or of the next one once it has passed. ISO date. */
export function defaultStudentValidUntil(today: string): string {
  const year = Number(today.slice(0, 4));
  const end = `${year}-12-31`;
  return end > today ? end : `${year + 1}-12-31`;
}

/** The same suggestion as "dd/mm/aaaa", for a form field, from the current day in the platform's time zone. */
export function suggestedStudentValidity(now: Date = new Date()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  return defaultStudentValidUntil(today).split("-").reverse().join("/");
}

/**
 * US3.1 / US3.2 — one card holder typed by school staff. `today` is the school's calendar day, so a
 * birth date cannot be in the future and a card cannot be born expired.
 */
export function memberInput(today: string, options: { validUntilRequired?: boolean } = {}) {
  const validUntilRequired = options.validUntilRequired ?? true;
  const student = z.object({
    kind: z.literal("student"),
    ...memberFields(today),
    enrollmentCode: optionalText(60),
    course: optionalText(120),
    classGroup: optionalText(60),
    validUntil: z.string().transform((v, ctx) => {
      if (v.trim() === "") {
        // D138: a student card needs a validity. Only the CSV import reads it as optional (a new student gets the suggested day).
        if (validUntilRequired) ctx.addIssue({ code: "custom", message: "Informe a validade da carteirinha (dd/mm/aaaa)." });
        return null;
      }
      const date = parseCalendarDate(v);
      if (!date || date <= today || date > addYears(today, 10)) {
        ctx.addIssue({ code: "custom", message: "Use uma data futura, em até 10 anos (dd/mm/aaaa)." });
      }
      return date;
    }),
  });
  const employee = z.object({
    kind: z.literal("employee"),
    ...memberFields(today),
    jobTitle: optionalText(80),
    department: optionalText(80),
  });
  return z.discriminatedUnion("kind", [student, employee], { error: "Escolha aluno ou funcionário." });
}
export type MemberInput = z.output<ReturnType<typeof memberInput>>;

export const PAGE_SIZE = 20;

/** Sortable columns of the members list (URL `ordem`); "detalhe" is course · class or job · department. */
export const MEMBER_SORT_KEYS = ["nome", "carteirinha", "detalhe", "foto", "acesso", "situacao"] as const;
export type MemberSortKey = (typeof MEMBER_SORT_KEYS)[number];
export const SORT_DIRECTIONS = ["asc", "desc"] as const;

/** URL `foto`, in the order the "foto" column sorts ascending. */
export const PHOTO_FILTERS = ["ausente", "pendente", "aprovada", "recusada"] as const;
export type PhotoFilter = (typeof PHOTO_FILTERS)[number];
export const PHOTO_FILTER_LABEL: Record<PhotoFilter, string> = { ausente: "Sem foto", pendente: "Foto em análise", aprovada: "Foto aprovada", recusada: "Foto reprovada" };

/** URL `acesso`: whether the member already activated an account. */
export const ACCESS_FILTERS = ["ativado", "nao_ativado"] as const;
export type AccessFilter = (typeof ACCESS_FILTERS)[number];
export const ACCESS_FILTER_LABEL: Record<AccessFilter, string> = { ativado: "Acesso ativado", nao_ativado: "Acesso não ativado" };

export const listMembersQuery = z.object({
  q: z.string().trim().max(80).default(""),
  status: z.union([z.enum(MEMBER_STATUSES), z.literal("")]).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  // A hand-edited or stale link falls back to the default instead of failing the page.
  ordem: z.enum(MEMBER_SORT_KEYS).catch("nome"),
  sentido: z.enum(SORT_DIRECTIONS).catch("asc"),
  foto: z.union([z.enum(PHOTO_FILTERS), z.literal("")]).catch(""),
  acesso: z.union([z.enum(ACCESS_FILTERS), z.literal("")]).catch(""),
});
export type ListMembersQuery = z.output<typeof listMembersQuery>;

/** D171 — every kind of member an institution lists together. Dependents are listed, never registered here. */
export const MEMBER_KINDS = [...REGISTRABLE_KINDS, "dependent"] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

/** The institution's own list: every kind, or the one in `tipo`. */
export const institutionMembersQuery = listMembersQuery.extend({ tipo: z.union([z.enum(MEMBER_KINDS), z.literal("")]).catch("") });

export const ADMIN_PAGE_SIZES = ["25", "50", "100"] as const;

/** D168 — the platform admin's list mixes both kinds and lets the page size be chosen. */
export const adminMembersQuery = listMembersQuery.extend({
  tipo: z.union([z.enum(REGISTRABLE_KINDS), z.literal("")]).catch(""),
  por: z.enum(ADMIN_PAGE_SIZES).catch("25").transform(Number),
});
export type AdminMembersQuery = z.output<typeof adminMembersQuery>;
