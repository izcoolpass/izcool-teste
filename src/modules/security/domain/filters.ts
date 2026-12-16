import { z } from "zod";
import type { SearchParams } from "@/shared/kernel/search-params";

/** Rows per page on /admin/seguranca and /admin/seguranca/auditoria. */
export const PAGE_SIZE = 50;

export const SEVERITIES = ["info", "warning", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const PERIODS = ["24h", "7d", "30d", "custom", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** What the reader needs to bound a time column; the zone arithmetic for dates happens in SQL. */
export interface PeriodWindow {
  sinceHours: number | null;
  /** First day, inclusive (YYYY-MM-DD, America/Sao_Paulo). */
  fromDate: string | null;
  /** Last day, inclusive (YYYY-MM-DD, America/Sao_Paulo). */
  toDate: string | null;
}

export interface SecurityFilters {
  severity: Severity | null;
  /** An exact kind ("app.error") or a prefix ("auth" matches "auth.*"). */
  kind: string | null;
  period: Period;
  from: string | null;
  to: string | null;
  accountEmail: string | null;
  schoolId: string | null;
  partnerId: string | null;
  /** Support digest, exact. */
  code: string | null;
  cursor: string | null;
}

export interface AuditFilters {
  action: string | null;
  entity: string | null;
  entityId: string | null;
  period: Period;
  from: string | null;
  to: string | null;
  accountEmail: string | null;
  schoolId: string | null;
  partnerId: string | null;
  /** `seq` of the last row already shown. */
  cursor: string | null;
}

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

/** The value when it is a non-blank string that passes `schema`; null otherwise (a bad link filters nothing). */
function pick<T>(params: SearchParams, name: string, schema: z.ZodType<T>): T | null {
  const raw = first(params[name]);
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parsed = schema.safeParse(raw.trim());
  return parsed.success ? parsed.data : null;
}

const dotted = z.string().max(60).regex(/^[a-z0-9_.]+$/);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const parsed = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(v);
  }, "invalid date");
const email = z.email().max(254);
const uuid = z.uuid();

function period(params: SearchParams, fallback: Period): { period: Period; from: string | null; to: string | null } {
  const from = pick(params, "from", isoDate);
  const to = pick(params, "to", isoDate);
  const chosen = pick(params, "period", z.enum(PERIODS)) ?? (from || to ? "custom" : fallback);
  if (chosen !== "custom") return { period: chosen, from: null, to: null };
  // A reversed range is swapped rather than answered with an empty list.
  return from && to && from > to ? { period: "custom", from: to, to: from } : { period: "custom", from, to };
}

export function parseSecurityFilters(params: SearchParams): SecurityFilters {
  return {
    severity: pick(params, "severity", z.enum(SEVERITIES)),
    kind: pick(params, "kind", dotted),
    ...period(params, "7d"),
    accountEmail: pick(params, "account", email),
    schoolId: pick(params, "school", uuid),
    partnerId: pick(params, "partner", uuid),
    code: pick(params, "code", z.string().max(64).regex(/^[A-Za-z0-9_-]+$/)),
    cursor: pick(params, "cursor", uuid),
  };
}

export function parseAuditFilters(params: SearchParams): AuditFilters {
  return {
    action: pick(params, "action", dotted),
    entity: pick(params, "entity", z.string().max(40).regex(/^[a-z_]+$/)),
    entityId: pick(params, "entityId", uuid),
    ...period(params, "30d"),
    accountEmail: pick(params, "account", email),
    schoolId: pick(params, "school", uuid),
    partnerId: pick(params, "partner", uuid),
    cursor: pick(params, "cursor", z.string().regex(/^\d{1,18}$/)),
  };
}

const HOURS: Partial<Record<Period, number>> = { "24h": 24, "7d": 168, "30d": 720 };

export function periodWindow(filters: { period: Period; from: string | null; to: string | null }): PeriodWindow {
  if (filters.period === "custom") return { sinceHours: null, fromDate: filters.from, toDate: filters.to };
  return { sinceHours: HOURS[filters.period] ?? null, fromDate: null, toDate: null };
}

/** The active filters as a query string for the "Próxima página" link and other links (empty values dropped). */
export function toQuery(values: Record<string, string | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) q.set(key, value);
  const text = q.toString();
  return text ? `?${text}` : "";
}

/** Query string (URL parameter names) that reproduces `filters`, pointing at the page after `cursor`. */
export function securityQuery(filters: SecurityFilters, cursor: string | null): string {
  return toQuery({ severity: filters.severity, kind: filters.kind, period: filters.period, from: filters.from, to: filters.to, account: filters.accountEmail, school: filters.schoolId, partner: filters.partnerId, code: filters.code, cursor });
}

export function auditQuery(filters: AuditFilters, cursor: string | null): string {
  return toQuery({ action: filters.action, entity: filters.entity, entityId: filters.entityId, period: filters.period, from: filters.from, to: filters.to, account: filters.accountEmail, school: filters.schoolId, partner: filters.partnerId, cursor });
}
