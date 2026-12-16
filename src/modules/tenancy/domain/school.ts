import { z } from "zod";
import { CLIENT_KINDS } from "@/shared/domain/client-terms";
import { isValidMemberCodePrefix } from "@/shared/domain/member-code";
import { parseBrPhone } from "@/shared/domain/phone";
import { singleLineText } from "@/shared/domain/text";

export { UF } from "@/shared/domain/geo";
import { UF } from "@/shared/domain/geo";

export const SCHOOL_STATUSES = ["trial", "active", "suspended", "cancelled"] as const;
export type SchoolStatus = (typeof SCHOOL_STATUSES)[number];

/** "Colégio São João — Centro" → "colegio-sao-joao-centro" (the DB slug rule). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** A suggested card prefix from the name's initials: "Colégio Pioneiro" → "CP". */
export function suggestPrefix(name: string): string {
  const words = slugify(name).split("-").filter((w) => w.length > 2 || /\d/.test(w));
  const initials = words.map((w) => w[0]!.toUpperCase()).join("").slice(0, 4);
  return initials.length >= 2 ? initials : slugify(name).replace(/-/g, "").slice(0, 3).toUpperCase();
}

const optionalText = (max: number) =>
  z
    .string()
    .transform(singleLineText)
    .pipe(z.string().max(max))
    .transform((v) => (v === "" ? null : v));
/** A person's or school's name: one clean line (INPUT-6). */
const nameText = (message: string) => z.string().transform(singleLineText).pipe(z.string().min(3, message).max(120));

/** US1.1 — the school and its first coordinator, created together. */
export const createSchoolInput = z.object({
  /** D143: Escola or Empresa; only the screen words change. */
  kind: z.enum(CLIENT_KINDS, "Escolha Escola ou Empresa.").default("school"),
  name: nameText("Use pelo menos 3 caracteres."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(60)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use letras minúsculas, números e hífens."),
  memberCodePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .refine(isValidMemberCodePrefix, "De 2 a 6 letras ou números, sem espaços."),
  planId: z.string().regex(/^[a-z_]{2,30}$/, "Escolha um plano."),
  city: optionalText(80),
  state: z.union([z.enum(UF), z.literal("")]).transform((v) => (v === "" ? null : v)),
  networkId: z.union([z.uuid(), z.literal("")]).transform((v) => (v === "" ? null : v)),
  whatsapp: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const phone = parseBrPhone(v);
      if (!phone) ctx.addIssue({ code: "custom", message: "Informe um celular com DDD." });
      return phone;
    }),
  coordinatorName: nameText("Informe o nome completo."),
  coordinatorEmail: z.string().trim().toLowerCase().max(254).pipe(z.email("Informe um e-mail válido.")),
});
export type CreateSchoolInput = z.output<typeof createSchoolInput>;

/** `rede` value for the institutions that belong to no network. */
export const NO_NETWORK = "independente";

/** Filters and sort of the institutions list (D168). Without a direction, "membros" starts with the largest. */
export const listSchoolsQuery = z.object({
  q: z.string().trim().max(80).default(""),
  status: z.union([z.enum(SCHOOL_STATUSES), z.literal("")]).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  // A hand-edited or stale link falls back to the default instead of failing the page.
  tipo: z.union([z.enum(CLIENT_KINDS), z.literal("")]).catch(""),
  rede: z.union([z.uuid(), z.literal(NO_NETWORK), z.literal("")]).catch(""),
  ordem: z.enum(["nome", "prefixo", "membros"]).catch("nome"),
  sentido: z.enum(["asc", "desc"]).optional().catch(undefined),
}).transform((q) => ({ ...q, sentido: q.sentido ?? (q.ordem === "membros" ? ("desc" as const) : ("asc" as const)) }));
export type ListSchoolsQuery = z.output<typeof listSchoolsQuery>;

export const PAGE_SIZE = 20;

/** Allowed commercial transitions of a school (super admin). */
/** How a school status reads on screen and in reports. */
export const SCHOOL_STATUS_LABEL: Record<SchoolStatus, string> = {
  trial: "Em teste",
  active: "Ativa",
  suspended: "Suspensa",
  cancelled: "Cancelada",
};

export const SCHOOL_TRANSITIONS: Record<SchoolStatus, readonly SchoolStatus[]> = {
  trial: ["active", "suspended", "cancelled"],
  active: ["suspended", "cancelled"],
  suspended: ["active", "cancelled"],
  cancelled: [],
};
