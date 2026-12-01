import { z } from "zod";
import { BODY_MAX, internalLink, TITLE_MAX } from "./notification";

/** D155 — the super admin's notices and push controls. Pure rules; recipients, caps and pauses are enforced in SQL. */

export const PLATFORM_SCOPES = ["all", "schools", "network", "partner", "account"] as const;
export type PlatformScope = (typeof PLATFORM_SCOPES)[number];

export const PLATFORM_ROLES = ["student", "employee", "dependent", "school_admin", "school_staff", "network_admin", "partner_owner"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_ROLE_LABEL: Record<PlatformRole, string> = {
  student: "Alunos", employee: "Funcionários", dependent: "Dependentes", school_admin: "Coordenação/RH",
  school_staff: "Equipe da escola", network_admin: "Rede", partner_owner: "Donos de loja",
};

/** Push types the super admin can pause. "system" is never one of them. */
export const PAUSABLE_SOURCES = ["offer", "birthday", "winback", "school_notice", "platform_notice"] as const;
export type PausableSource = (typeof PAUSABLE_SOURCES)[number];

export const PAUSABLE_SOURCE_LABEL: Record<PausableSource, string> = {
  offer: "Ofertas", birthday: "Aniversário", winback: "Reconquista", school_notice: "Avisos da escola", platform_notice: "Comunicados",
};

export const MAX_AUDIENCE_IDS = 200;

const ids = z.array(z.uuid("Escolha um destino válido.")).max(MAX_AUDIENCE_IDS, `Escolha até ${MAX_AUDIENCE_IDS} destinos.`);

/** scope "all" needs no ids; "account" exactly one; the others at least one. */
export const platformAudience = z
  .object({
    scope: z.enum(PLATFORM_SCOPES, "Escolha quem recebe o aviso."),
    ids: ids.default([]),
    roles: z.array(z.enum(PLATFORM_ROLES, "Papel inválido.")).max(PLATFORM_ROLES.length).default([]),
  })
  .superRefine((a, ctx) => {
    if (a.scope !== "all" && a.ids.length === 0) ctx.addIssue({ code: "custom", path: ["ids"], message: "Escolha para quem vai o aviso." });
    if (a.scope === "account" && a.ids.length !== 1) ctx.addIssue({ code: "custom", path: ["ids"], message: "Escolha uma conta só." });
    if (a.scope === "network" && a.ids.length !== 1) ctx.addIssue({ code: "custom", path: ["ids"], message: "Escolha uma rede só." });
    if (a.scope === "partner" && a.ids.length !== 1) ctx.addIssue({ code: "custom", path: ["ids"], message: "Escolha uma loja só." });
  })
  // Normalised for the SQL function: ids only where the scope reads them, roles unique and ignored for one account.
  .transform((a) => ({
    scope: a.scope,
    ids: a.scope === "all" ? [] : [...new Set(a.ids)],
    roles: a.scope === "account" ? [] : [...new Set(a.roles)],
  }));
export type PlatformAudience = z.output<typeof platformAudience>;

const text = (min: number, max: number, what: string) =>
  z.string().trim().min(min, `${what} precisa de pelo menos ${min} caracteres.`).max(max, `${what} aceita até ${max} caracteres.`);

export const PLATFORM_KINDS = ["system", "notice"] as const;

export const platformNoticeInput = z.object({
  kind: z.enum(PLATFORM_KINDS, "Escolha o tipo do aviso."),
  title: text(2, TITLE_MAX, "O título"),
  body: text(2, BODY_MAX, "O texto"),
  /** Optional internal path; blank = none. */
  link: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || internalLink(v) !== null, "Use um link interno, como /carteirinha/beneficios."),
  audience: platformAudience,
});
export type PlatformNoticeInput = z.output<typeof platformNoticeInput>;

export const pushSettingsInput = z.object({
  pausedAll: z.boolean(),
  pausedSources: z.array(z.enum(PAUSABLE_SOURCES)).max(PAUSABLE_SOURCES.length).transform((v) => [...new Set(v)]),
  maxWeeklyCap: z.number().int("Informe um número de 0 a 7.").min(0, "Informe um número de 0 a 7.").max(7, "Informe um número de 0 a 7."),
});
export type PushSettingsInput = z.output<typeof pushSettingsInput>;

export const schoolPushCapInput = z.object({
  schoolId: z.uuid("Escola inválida."),
  cap: z.number().int("Informe um número de 0 a 7.").min(0, "Informe um número de 0 a 7.").max(7, "Informe um número de 0 a 7."),
  locked: z.boolean(),
});
export type SchoolPushCapInput = z.output<typeof schoolPushCapInput>;
