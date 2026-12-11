import "server-only";
import { sql } from "drizzle-orm";
import type { Actor } from "@/modules/identity";
import { schoolPendingWork } from "@/modules/membership";
import { REPORT_TIME_ZONE } from "@/modules/tenancy";
import { clientTerms } from "@/shared/domain/client-terms";
import { decimalStringToCents } from "@/shared/domain/money";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { schoolPainelSummary, storePainelSummary, type SchoolPainelFacts, type SchoolPainelSummary, type StorePainelFacts, type StorePainelSummary } from "../application/painel-summary";
import { ownScope } from "../domain/statistics";
import { painelNps } from "./privileged-painel-nps";
import { n } from "./sql-window";

/**
 * The Painel reads run as the viewer's own session (RLS is the second lock) and each names the store or school
 * of the ACTIVE profile, never input. Month bounds are resolved in SQL, never from a JS timestamp.
 */

/** Two statements: the counts, and the last 5 approved uses. A store has no time zone of its own: São Paulo. */
export async function storePainelSql(tx: SqlExecutor, partnerId: string): Promise<StorePainelFacts> {
  const month = sql`date_trunc('month', now() at time zone ${REPORT_TIME_ZONE})`;
  const [counts, uses] = await Promise.all([
    tx.execute(sql`
      with b as (select (${month} at time zone ${REPORT_TIME_ZONE}) as cs, ((${month} - interval '1 month') at time zone ${REPORT_TIME_ZONE}) as ps)
      select u.*, o.*, ps.*, st.*
        from b,
             lateral (select (count(*) filter (where r.created_at >= b.cs))::int as uses_cur,
                             (count(*) filter (where r.created_at < b.cs))::int as uses_prev,
                             (count(*) filter (where r.created_at < least(b.ps + (now() - b.cs), b.cs)))::int as uses_prev_to_date,
                             coalesce(sum(r.saved_amount) filter (where r.created_at >= b.cs), 0)::text as saved_cur
                        from app.redemptions r
                       where r.partner_id = ${partnerId}::uuid and r.status = 'approved' and r.created_at >= b.ps) u,
             lateral (select (count(*) filter (where status = 'active' and approval_status = 'approved'))::int as offers_active,
                             (count(*) filter (where approval_status = 'pending' and status <> 'archived'))::int as offers_pending
                        from app.benefits where partner_id = ${partnerId}::uuid) o,
             lateral (select (count(*) filter (where status = 'active'))::int as partnerships_active,
                             (count(*) filter (where status = 'pending'))::int as invites
                        from app.partnerships where partner_id = ${partnerId}::uuid) ps,
             lateral (select count(*)::int as attendants from app.partner_staff where partner_id = ${partnerId}::uuid and status = 'active') st`),
    // Left joins: a use stays listed when the session no longer reads its school or offer (ended partnership).
    tx.execute<{ id: string; created_at: Date | string; time_zone: string | null; school_name: string | null; title: string | null }>(sql`
      select r.id, r.created_at, sc.time_zone, sc.name as school_name, b.title
        from app.redemptions r
        left join app.schools sc on sc.id = r.school_id
        left join app.benefits b on b.id = r.benefit_id and b.partner_id = r.partner_id
       where r.partner_id = ${partnerId}::uuid and r.status = 'approved'
       order by r.created_at desc, r.id desc
       limit 5`),
  ]);
  const c = counts[0];
  return {
    usesThisMonth: n(c?.uses_cur), usesLastMonth: n(c?.uses_prev), usesLastMonthToDate: n(c?.uses_prev_to_date),
    savedThisMonthCents: decimalStringToCents(String(c?.saved_cur ?? "0")),
    activeOffers: n(c?.offers_active), offersAwaitingApproval: n(c?.offers_pending),
    activePartnerships: n(c?.partnerships_active), pendingInvites: n(c?.invites), activeAttendants: n(c?.attendants),
    lastUses: uses.map((r) => ({ id: r.id, at: new Date(r.created_at), timeZone: r.time_zone ?? REPORT_TIME_ZONE, schoolName: r.school_name, benefitTitle: r.title })),
  };
}

/** One statement. Null when the session does not read the school (another school's id). */
export async function schoolPainelSql(tx: SqlExecutor, schoolId: string): Promise<SchoolPainelFacts | null> {
  const [r] = await tx.execute(sql`
    with s as (select id, member_limit, (date_trunc('month', now() at time zone time_zone) at time zone time_zone) as cs from app.schools where id = ${schoolId}::uuid)
    select s.member_limit, m.*, u.*,
           (select count(*)::int from app.partnerships ps join app.partners p on p.id = ps.partner_id
             where ps.school_id = s.id and ps.status = 'active' and p.status = 'active') as active_partners
      from s,
           lateral (select (count(*) filter (where kind = 'student'))::int as students, (count(*) filter (where kind = 'employee'))::int as employees,
                           (count(*) filter (where kind = 'dependent'))::int as dependents,
                           count(*)::int as active_cards, (count(*) filter (where account_id is not null))::int as activated_cards
                      from app.members where school_id = s.id and status = 'active') m,
           lateral (select count(*)::int as uses_cur, coalesce(sum(saved_amount), 0)::text as saved_cur
                      from app.redemptions where school_id = s.id and status = 'approved' and created_at >= s.cs) u`);
  if (!r) return null;
  return {
    memberLimit: n(r.member_limit), students: n(r.students), employees: n(r.employees), dependents: n(r.dependents),
    activeCards: n(r.active_cards), activatedCards: n(r.activated_cards), activePartners: n(r.active_partners),
    usesThisMonth: n(r.uses_cur), savedThisMonthCents: decimalStringToCents(String(r.saved_cur ?? "0")),
  };
}

/** The store owner's Painel; null for any other profile. The NPS read runs in parallel (privileged, see painelNps). */
export async function storePainel(actor: Actor): Promise<StorePainelSummary | null> {
  const scope = ownScope(actor.profile);
  if (scope?.kind !== "loja") return null;
  const [facts, nps] = await Promise.all([
    withUserTransaction({ accountId: actor.accountId }, (tx) => storePainelSql(executorOf(tx), scope.id)),
    painelNps(actor.accountId, { kind: "loja", id: scope.id }),
  ]);
  return storePainelSummary(facts, nps);
}

/** The school's (or company's) Painel; null for any other profile or a school the session cannot read. Queues reuse schoolPendingWork (cached per request with the menu marks). */
export async function schoolPainel(actor: Actor): Promise<SchoolPainelSummary | null> {
  const scope = ownScope(actor.profile);
  if (scope?.kind !== "escola") return null;
  const [facts, queues] = await Promise.all([
    withUserTransaction({ accountId: actor.accountId }, (tx) => schoolPainelSql(executorOf(tx), scope.id)),
    schoolPendingWork(actor),
  ]);
  if (!facts) return null;
  const moderatesOffers = actor.profile.kind === "role" && actor.profile.role === "school_admin";
  return schoolPainelSummary(facts, queues, clientTerms(actor.profile.clientKind), moderatesOffers);
}
