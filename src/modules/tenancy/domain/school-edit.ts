import { z } from "zod";
import { CLIENT_KIND_LABEL, CLIENT_KINDS, type ClientKind } from "@/shared/domain/client-terms";
import { toChangeEntry, type ChangeEntry, type ChangeSpec, type HistoryRecord } from "@/shared/domain/change-history";
import { createSchoolInput, SCHOOL_STATUS_LABEL, type SchoolStatus } from "./school";

/** D133 — the super admin edits a school as support. Business data is audited old → new; the secretaria's number only as "changed". */

export const EDIT_REASON_MIN = 10;
export const EDIT_REASON_MAX = 500;
export const NOTHING_CHANGED_MESSAGE = "Nada mudou.";
export const IDENTITY_LOCKED_MESSAGE = "A instituição já tem membros: os códigos das carteirinhas levam o prefixo e o identificador não muda mais.";
export const MEMBER_LIMIT_MAX = 1_000_000;

const memberLimit = z
  .string()
  .trim()
  .regex(/^\d{1,7}$/, "Informe um número inteiro.")
  .transform(Number)
  .pipe(z.number().int().min(1, "O limite precisa ser de pelo menos 1.").max(MEMBER_LIMIT_MAX, "Limite alto demais."));

/** The form as posted. `slug` and `memberCodePrefix` are absent when the form shows them read-only. */
export const schoolEditInput = createSchoolInput
  .pick({ kind: true, name: true, city: true, state: true, planId: true, networkId: true, whatsapp: true })
  .extend({
    schoolId: z.uuid(),
    // No default here: a post without the field must never turn a company back into a school.
    kind: z.enum(CLIENT_KINDS).optional(),
    memberLimit,
    slug: createSchoolInput.shape.slug.optional(),
    memberCodePrefix: createSchoolInput.shape.memberCodePrefix.optional(),
    reason: z.string().trim().min(EDIT_REASON_MIN, `Explique o motivo (mínimo ${EDIT_REASON_MIN} caracteres).`).max(EDIT_REASON_MAX, `Use no máximo ${EDIT_REASON_MAX} caracteres.`),
  });
export type SchoolEditPatch = z.output<typeof schoolEditInput>;

export interface EditableSchool {
  kind: ClientKind;
  name: string;
  city: string | null;
  state: string | null;
  planId: string;
  networkId: string | null;
  whatsapp: string | null;
  memberLimit: number;
  slug: string;
  memberCodePrefix: string;
}

/** What only the transaction knows: the member counts and the names of every plan and network. */
export interface SchoolEditFacts {
  activeMembers: number;
  totalMembers: number;
  planNames: Readonly<Record<string, string>>;
  networkNames: Readonly<Record<string, string>>;
}

export type SchoolChanges = Partial<EditableSchool>;

export type SchoolEditPlan =
  | { ok: true; changes: SchoolChanges; before: Record<string, string | null>; after: Record<string, string | null> }
  | { ok: false; reason: "nothing_changed" }
  | { ok: false; reason: "invalid"; fields: Record<string, string[]> };

export const WHATSAPP_AUDIT_KEY = "whatsapp";

const AUDIT_KEY: Record<keyof EditableSchool, string> = {
  kind: "kind", name: "name", city: "city", state: "state", planId: "plan", networkId: "network", whatsapp: WHATSAPP_AUDIT_KEY,
  memberLimit: "member_limit", slug: "slug", memberCodePrefix: "member_code_prefix",
};
const KEYS = Object.keys(AUDIT_KEY) as Array<keyof EditableSchool>;

/** Decides what an edit writes. Pure: the store hands over the locked row and the transaction applies the answer. */
export function planSchoolEdit(current: EditableSchool, patch: SchoolEditPatch, facts: SchoolEditFacts): SchoolEditPlan {
  const wanted: SchoolChanges = {
    kind: patch.kind, name: patch.name, city: patch.city, state: patch.state, planId: patch.planId, networkId: patch.networkId,
    whatsapp: patch.whatsapp, memberLimit: patch.memberLimit,
    ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
    ...(patch.memberCodePrefix !== undefined ? { memberCodePrefix: patch.memberCodePrefix } : {}),
  };
  const changes: SchoolChanges = {};
  for (const key of KEYS) if (wanted[key] !== undefined && wanted[key] !== current[key]) Object.assign(changes, { [key]: wanted[key] });

  const invalid: Record<string, string[]> = {};
  if (changes.planId !== undefined && !(changes.planId in facts.planNames)) invalid.planId = ["Escolha um plano."];
  if (changes.networkId && !(changes.networkId in facts.networkNames)) invalid.networkId = ["Escolha uma rede da lista."];
  if (changes.memberLimit !== undefined && changes.memberLimit < facts.activeMembers) {
    invalid.memberLimit = [`A instituição tem ${facts.activeMembers} membros ativos. O limite não pode ficar abaixo disso.`];
  }
  if (facts.totalMembers > 0) {
    if (changes.slug !== undefined) invalid.slug = [IDENTITY_LOCKED_MESSAGE];
    if (changes.memberCodePrefix !== undefined) invalid.memberCodePrefix = [IDENTITY_LOCKED_MESSAGE];
  }
  if (Object.keys(invalid).length > 0) return { ok: false, reason: "invalid", fields: invalid };
  const keys = KEYS.filter((k) => changes[k] !== undefined);
  if (keys.length === 0) return { ok: false, reason: "nothing_changed" };

  const before: Record<string, string | null> = {};
  const after: Record<string, string | null> = {};
  for (const key of keys) {
    const name = AUDIT_KEY[key];
    if (key === "whatsapp") {
      // A phone number is personal data and the audit chain outlives any erasure: only the fact is kept.
      before[name] = null;
      after[name] = "changed";
    } else if (key === "planId") {
      before[name] = facts.planNames[current.planId] ?? current.planId;
      after[name] = facts.planNames[changes.planId!] ?? changes.planId!;
    } else if (key === "networkId") {
      before[name] = current.networkId ? (facts.networkNames[current.networkId] ?? null) : null;
      after[name] = changes.networkId ? (facts.networkNames[changes.networkId] ?? null) : null;
    } else {
      const value = changes[key];
      before[name] = current[key] === null ? null : String(current[key]);
      after[name] = value === null || value === undefined ? null : String(value);
    }
  }
  return { ok: true, changes, before, after };
}

// ---------------------------------------------------------------------------------------------
// The "Alterações" card of a school
// ---------------------------------------------------------------------------------------------

export const SCHOOL_EDIT_ACTIONS = ["support.school_update", "school.status"] as const;

const SCHOOL_SPEC: ChangeSpec = {
  titles: { "support.school_update": "Dados da instituição editados", "school.status": "Situação da instituição alterada" },
  labels: {
    kind: "Tipo", name: "Nome", city: "Cidade", state: "UF", plan: "Plano", network: "Rede", whatsapp: "WhatsApp da secretaria",
    member_limit: "Limite de membros", dependents_enabled: "Dependentes", dependent_slot_requests_enabled: "Pedidos para liberar vaga",
    dependent_slot_wait_days: "Espera para pedir vaga", dependent_slot_limit_months: "Limite de liberações de vaga", slug: "Identificador", member_code_prefix: "Prefixo da carteirinha", status: "Situação",
  },
  personal: new Set(["whatsapp"]),
  format: (key, value) => {
    if (value === null || value === undefined || value === "") return key === "network" ? "Independente" : "vazio";
    if (key === "dependents_enabled") return value === "true" ? "Ligados" : "Desligados";
    if (key === "dependent_slot_requests_enabled") return value === "true" ? "Ligados" : "Desligados";
    if (key === "dependent_slot_wait_days") return `${value} dias`;
    if (key === "dependent_slot_limit_months") return value === "1" ? "1 por mês" : `1 a cada ${value} meses`;
    if (key === "kind") return CLIENT_KIND_LABEL[value as ClientKind] ?? String(value);
    return key === "status" ? (SCHOOL_STATUS_LABEL[value as SchoolStatus] ?? String(value)) : String(value);
  },
};

export const toSchoolEditEntry = (r: HistoryRecord): ChangeEntry => toChangeEntry(r, SCHOOL_SPEC);
