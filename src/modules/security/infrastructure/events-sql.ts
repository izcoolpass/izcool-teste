import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { periodWindow, type AuditFilters, type SecurityFilters, type Severity } from "../domain/filters";
import type { ActorRef, AuditRow, FilterOptions, SecurityEventDetail, SecurityEventRow, SecuritySummary } from "../application/read-models";

/**
 * Read queries for /admin/seguranca and /admin/seguranca/auditoria. They take an executor so the integration
 * tests run them inside the rolled-back harness transaction. One statement per screen (joins, no
 * per-row lookups). Keyset pagination resolves the cursor row inside SQL: a timestamp read back
 * through JS has lost its microseconds and would skip or repeat rows.
 */

const ZONE = "America/Sao_Paulo";
const iso = (value: unknown) => new Date(value as string | Date).toISOString();
const n = (value: unknown) => Number(value ?? 0);

/** `col` inside the window: relative hours, or whole days (inclusive) in the business time zone. */
function inWindow(column: SQL, filters: { period: SecurityFilters["period"]; from: string | null; to: string | null }): SQL {
  const w = periodWindow(filters);
  return sql`(${w.sinceHours}::int is null or ${column} > now() - make_interval(hours => ${w.sinceHours}::int))
    and (${w.fromDate}::date is null or ${column} >= (${w.fromDate}::date)::timestamp at time zone ${ZONE})
    and (${w.toDate}::date is null or ${column} < ((${w.toDate}::date + 1))::timestamp at time zone ${ZONE})`;
}

/** An unknown e-mail resolves to NULL and so matches no row, which is the honest answer. */
const accountMatches = (column: SQL, email: string | null) =>
  sql`(${email}::text is null or ${column} = (select id from app.accounts where email_canonical = app_private.canonical_email(${email}::text)))`;

const actorOf = (r: Record<string, unknown>): ActorRef | null =>
  r.actor_account_id ? { id: String(r.actor_account_id), name: String(r.actor_name ?? ""), email: String(r.actor_email ?? "") } : null;

type EventRecord = Record<string, unknown>;

const toEvent = (r: EventRecord): SecurityEventRow => ({
  id: String(r.id),
  firstSeenAt: iso(r.first_seen_at),
  lastSeenAt: iso(r.last_seen_at),
  kind: String(r.kind),
  severity: r.severity as Severity,
  statusCode: r.status_code === null ? null : n(r.status_code),
  method: (r.method as string | null) ?? null,
  path: (r.path as string | null) ?? null,
  occurrences: n(r.occurrences),
  digest: (r.digest as string | null) ?? null,
  actor: actorOf(r),
  schoolName: (r.school_name as string | null) ?? null,
  partnerName: (r.partner_name as string | null) ?? null,
});

const EVENT_COLUMNS = sql`e.id, e.first_seen_at, e.last_seen_at, e.kind, e.severity::text as severity, e.status_code, e.method, e.path,
  e.occurrences, e.digest, e.actor_account_id, a.full_name as actor_name, a.email::text as actor_email,
  s.name as school_name, p.trade_name as partner_name`;

const EVENT_JOINS = sql`from app.security_events e
  left join app.accounts a on a.id = e.actor_account_id
  left join app.schools s on s.id = e.school_id
  left join app.partners p on p.id = e.partner_id`;

/**
 * Keyset page: rows strictly after the cursor row in (last_seen_at desc, id desc). `last_seen_at`
 * moves when an event repeats, so between two clicks a row can jump to the first page and be skipped
 * or shown twice: acceptable for a read-only viewer. If the cursor row is gone (the 90-day purge),
 * the query falls back to the first page instead of an empty one.
 */
export async function listSecurityEventsSql(tx: SqlExecutor, f: SecurityFilters, limit: number): Promise<SecurityEventRow[]> {
  const rows = await tx.execute<EventRecord>(sql`
    select ${EVENT_COLUMNS} ${EVENT_JOINS}
     where (${f.severity}::text is null or e.severity = ${f.severity}::app.security_severity)
       and (${f.kind}::text is null or e.kind = ${f.kind}::text or starts_with(e.kind, ${f.kind}::text || '.'))
       and ${inWindow(sql`e.last_seen_at`, f)}
       and ${accountMatches(sql`e.actor_account_id`, f.accountEmail)}
       and (${f.schoolId}::uuid is null or e.school_id = ${f.schoolId}::uuid)
       and (${f.partnerId}::uuid is null or e.partner_id = ${f.partnerId}::uuid)
       and (${f.code}::text is null or e.digest = ${f.code}::text or e.metadata->>'trace' = ${f.code}::text)
       and (${f.cursor}::uuid is null
            or not exists (select 1 from app.security_events c where c.id = ${f.cursor}::uuid)
            or (e.last_seen_at, e.id) < (select c.last_seen_at, c.id from app.security_events c where c.id = ${f.cursor}::uuid))
     order by e.last_seen_at desc, e.id desc
     limit ${limit}`);
  return rows.map(toEvent);
}

export async function securityEventSql(tx: SqlExecutor, id: string): Promise<SecurityEventDetail | null> {
  const [r] = await tx.execute<EventRecord>(sql`
    select ${EVENT_COLUMNS}, host(e.ip) as ip, e.user_agent, e.message, e.metadata, e.resolved_at ${EVENT_JOINS}
     where e.id = ${id}::uuid`);
  if (!r) return null;
  return {
    ...toEvent(r),
    ip: (r.ip as string | null) ?? null,
    userAgent: (r.user_agent as string | null) ?? null,
    message: (r.message as string | null) ?? null,
    metadata: (r.metadata as Record<string, unknown> | null) ?? {},
    resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
  };
}

export async function listAuditLogsSql(tx: SqlExecutor, f: AuditFilters, limit: number): Promise<AuditRow[]> {
  const rows = await tx.execute<Record<string, unknown>>(sql`
    select l.id, l.seq::text as seq, l.created_at, l.action, l.entity, l.entity_id, l.justification, l.before, l.after,
           l.actor_account_id, a.full_name as actor_name, a.email::text as actor_email, s.name as school_name, p.trade_name as partner_name
      from app.audit_logs l
      left join app.accounts a on a.id = l.actor_account_id
      left join app.schools s on s.id = l.school_id
      left join app.partners p on p.id = l.partner_id
     where (${f.action}::text is null or l.action = ${f.action}::text or starts_with(l.action, ${f.action}::text || '.'))
       and (${f.entity}::text is null or l.entity = ${f.entity}::text)
       and (${f.entityId}::uuid is null or l.entity_id = ${f.entityId}::uuid)
       and ${inWindow(sql`l.created_at`, f)}
       and ${accountMatches(sql`l.actor_account_id`, f.accountEmail)}
       and (${f.schoolId}::uuid is null or l.school_id = ${f.schoolId}::uuid)
       and (${f.partnerId}::uuid is null or l.partner_id = ${f.partnerId}::uuid)
       and (${f.cursor}::bigint is null or l.seq < ${f.cursor}::bigint)
     order by l.seq desc
     limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id),
    seq: String(r.seq),
    createdAt: iso(r.created_at),
    action: String(r.action),
    entity: String(r.entity),
    entityId: (r.entity_id as string | null) ?? null,
    justification: (r.justification as string | null) ?? null,
    before: r.before ?? null,
    after: r.after ?? null,
    actor: actorOf(r),
    schoolName: (r.school_name as string | null) ?? null,
    partnerName: (r.partner_name as string | null) ?? null,
  }));
}

export async function filterOptionsSql(tx: SqlExecutor): Promise<FilterOptions> {
  const [schools, partners] = await Promise.all([
    tx.execute<{ id: string; name: string }>(sql`select id, name from app.schools order by name limit 300`),
    tx.execute<{ id: string; name: string }>(sql`select id, trade_name as name from app.partners order by trade_name limit 300`),
  ]);
  return { schools: schools.map((r) => ({ id: r.id, name: r.name })), partners: partners.map((r) => ({ id: r.id, name: r.name })) };
}

export async function securitySummarySql(tx: SqlExecutor): Promise<SecuritySummary> {
  const [r] = await tx.execute<Record<string, unknown>>(sql`
    select coalesce(sum(occurrences) filter (where kind = 'app.error' and last_seen_at > now() - interval '24 hours'), 0)::int as errors_24h,
           coalesce(sum(occurrences) filter (where severity = 'critical' and resolved_at is null and last_seen_at > now() - interval '7 days'), 0)::int as critical_7d
      from app.security_events
     where last_seen_at > now() - interval '7 days'`);
  return { errors24h: n(r?.errors_24h), critical7d: n(r?.critical_7d) };
}
