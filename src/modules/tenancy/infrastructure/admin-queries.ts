import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { likePattern } from "@/shared/infrastructure/db/like";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { FormOptions, PlatformOverview, SchoolDetail, SchoolPage, SchoolRow } from "../application/read-models";
import { NO_NETWORK, PAGE_SIZE, type ListSchoolsQuery } from "../domain/school";
import { storeOwnersSql } from "./manager-sql";

/**
 * Read side of tenancy. Every query runs as the viewer's own session, so RLS decides WHAT is
 * visible (a network admin sees their network; only a super admin sees every school). Each screen
 * is one round trip with aggregates in SQL — no per-row queries (no N+1); independent statements
 * of one screen go out together (pipelined in the transaction).
 */

const n = (v: unknown) => Number(v ?? 0);

export { likePattern };

export async function platformOverview(viewer: SessionIdentity): Promise<PlatformOverview> {
  return withUserTransaction(viewer, async (tx) => {
    const [[t], attention] = await Promise.all([
      tx.execute<Record<string, unknown>>(sql`
      select
        (select count(*) from app.schools) as schools_total,
        (select count(*) from app.schools where status = 'active') as schools_active,
        (select count(*) from app.schools where status = 'trial') as schools_trial,
        (select count(*) from app.members where status = 'active') as members_active,
        (select count(*) from app.members where status = 'active' and account_id is not null) as members_activated,
        (select count(*) from app.partners where status = 'active') as partners_active,
        (select count(*) from app.redemptions where status = 'approved' and created_at > now() - interval '30 days') as redemptions_30d,
        (select coalesce(sum(saved_amount), 0)::text from app.redemptions where status = 'approved' and created_at > now() - interval '30 days') as savings_30d,
        (select count(*) from app.member_photos where status = 'pending' and is_current) as photos_pending,
        (select count(*) from app.security_events where severity = 'critical' and resolved_at is null and last_seen_at > now() - interval '24 hours') as critical_24h`),
      tx.execute<{ id: string; name: string; stale: number; members: number; member_limit: number }>(sql`
      select * from (
        select s.id, s.name, s.member_limit,
               (select count(*)::int from app.members m where m.school_id = s.id and m.status = 'active') as members,
               (select count(*)::int from app.member_photos p where p.school_id = s.id and p.status = 'pending' and p.is_current
                   and p.created_at < now() - interval '48 hours') as stale
          from app.schools s where s.status in ('trial', 'active')) x
       where x.stale > 0 or x.members >= x.member_limit * 0.9
       order by x.stale desc, x.members desc limit 5`),
    ]);
    return {
      schools: { total: n(t?.schools_total), active: n(t?.schools_active), trial: n(t?.schools_trial) },
      members: { active: n(t?.members_active), activated: n(t?.members_activated) },
      partnersActive: n(t?.partners_active),
      redemptions30d: n(t?.redemptions_30d),
      savings30d: String(t?.savings_30d ?? "0"),
      photosPending: n(t?.photos_pending),
      criticalEvents24h: n(t?.critical_24h),
      attention: attention.map((a) => ({ schoolId: a.id, name: a.name, stalePhotos: n(a.stale), members: n(a.members), memberLimit: n(a.member_limit) })),
    };
  });
}

type SchoolRecord = { id: string; name: string; kind: SchoolRow["kind"]; slug: string; city: string | null; state: string | null; member_code_prefix: string; status: SchoolRow["status"]; member_limit: number; members: number; network_name: string | null };

const toRow = (r: SchoolRecord): SchoolRow => ({
  id: r.id, name: r.name, kind: r.kind, slug: r.slug, city: r.city, state: r.state, prefix: r.member_code_prefix,
  status: r.status, memberLimit: n(r.member_limit), members: n(r.members), networkName: r.network_name,
});

/** Whitelisted ORDER BY fragments: the URL picks a key, never SQL text. `members` is the column alias of the query. */
const SCHOOL_SORT: Record<ListSchoolsQuery["ordem"], SQL> = { nome: sql`s.name`, prefixo: sql`s.member_code_prefix`, membros: sql`members` };

/** One page of the institutions list, filtered and sorted in SQL; the window count rides on the rows. */
export function schoolRowsSql(tx: SqlExecutor, query: ListSchoolsQuery) {
  const pattern = likePattern(query.q);
  return tx.execute<SchoolRecord & { total: number }>(sql`
      select s.id, s.name, s.kind::text as kind, s.slug, s.city, s.state, s.member_code_prefix, s.status, s.member_limit, n.name as network_name,
             (select count(*)::int from app.members m where m.school_id = s.id and m.status = 'active') as members,
             count(*) over ()::int as total
        from app.schools s left join app.networks n on n.id = s.network_id
       where (${query.q} = '' or s.name ilike ${pattern} or s.city ilike ${pattern} or s.slug ilike ${pattern} or s.member_code_prefix ilike ${pattern})
         and (${query.status} = '' or s.status::text = ${query.status})
         and (${query.tipo} = '' or s.kind::text = ${query.tipo})
         and (${query.rede} = '' or s.network_id::text = ${query.rede} or (${query.rede} = ${NO_NETWORK} and s.network_id is null))
       order by ${SCHOOL_SORT[query.ordem]} ${query.sentido === "desc" ? sql`desc` : sql`asc`}, s.name, s.id
       limit ${PAGE_SIZE} offset ${(query.page - 1) * PAGE_SIZE}`);
}

export async function listSchools(viewer: SessionIdentity, query: ListSchoolsQuery): Promise<SchoolPage> {
  return withUserTransaction(viewer, async (tx) => {
    const [rows, [c]] = await Promise.all([
      schoolRowsSql(executorOf(tx), query),
      tx.execute<Record<string, unknown>>(sql`
      select count(*) as total, count(*) filter (where status = 'active') as active, count(*) filter (where status = 'trial') as trial,
             coalesce(sum(member_limit) filter (where status in ('trial', 'active')), 0) as capacity,
             (select count(*) from app.members where status = 'active') as members
        from app.schools`),
    ]);
    return {
      rows: rows.map(toRow),
      total: n(rows[0]?.total),
      counts: { total: n(c?.total), active: n(c?.active), trial: n(c?.trial), members: n(c?.members), capacity: n(c?.capacity) },
    };
  });
}

export async function schoolDetail(viewer: SessionIdentity, schoolId: string): Promise<SchoolDetail | null> {
  return withUserTransaction(viewer, async (tx) => {
    const [[s], staff] = await Promise.all([
      tx.execute<SchoolRecord & { plan_name: string; whatsapp: string | null; created_at: string; activated: number }>(sql`
      select s.id, s.name, s.kind::text as kind, s.slug, s.city, s.state, s.member_code_prefix, s.status, s.member_limit, n.name as network_name,
             p.name as plan_name, st.whatsapp_number as whatsapp, s.created_at::text as created_at,
             (select count(*)::int from app.members m where m.school_id = s.id and m.status = 'active') as members,
             (select count(*)::int from app.members m where m.school_id = s.id and m.status = 'active' and m.account_id is not null) as activated
        from app.schools s
        join app.plans p on p.id = s.plan_id
        left join app.networks n on n.id = s.network_id
        left join app.school_settings st on st.school_id = s.id
       where s.id = ${schoolId}`),
      tx.execute<{ account_id: string; full_name: string; email: string; role: "school_admin" | "school_staff"; status: "invited" | "active" | "suspended" }>(sql`
      select a.id as account_id, a.full_name, a.email::text as email, ra.role, a.status
        from app.role_assignments ra join app.accounts a on a.id = ra.account_id
       where ra.school_id = ${schoolId} and ra.status = 'active'
       order by ra.role, a.full_name`),
    ]);
    if (!s) return null;
    return {
      ...toRow(s),
      planName: s.plan_name,
      whatsapp: s.whatsapp,
      createdAt: s.created_at,
      activated: n(s.activated),
      staff: staff.map((m) => ({ accountId: m.account_id, fullName: m.full_name, email: m.email, role: m.role, accountStatus: m.status })),
    };
  });
}

/** D165 — the people in charge of one store (RLS: the super admin reads every role). */
export const storeOwners = (viewer: SessionIdentity, partnerId: string) => withUserTransaction(viewer, (tx) => storeOwnersSql(executorOf(tx), partnerId));

export async function schoolFormOptions(viewer: SessionIdentity): Promise<FormOptions> {
  return withUserTransaction(viewer, async (tx) => {
    const [plans, networks] = await Promise.all([
      tx.execute<{ id: string; name: string; max_members: number }>(sql`select id, name, max_members from app.plans order by sort_order`),
      tx.execute<{ id: string; name: string }>(sql`select id, name from app.networks where status = 'active' order by name`),
    ]);
    return { plans: plans.map((p) => ({ id: p.id, name: p.name, maxMembers: n(p.max_members) })), networks: [...networks] };
  });
}
