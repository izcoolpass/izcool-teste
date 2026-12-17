import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { NetworkHealth, NetworkOverviewRow, NetworkRow, NetworkUnitHealth } from "../application/read-models";
import type { NetworkChange } from "../domain/network-changes";
import { ATTENTION, networkFigures } from "../domain/network-health";
import type { SchoolStatus } from "../domain/school";

/**
 * D181 - the super admin's numbers about networks, read as the viewer's own session (RLS). `app.network_unit_counts`
 * only serves networks the viewer administers, so the counts come straight from the tables, one grouped read each.
 * Active cards are counted as the member limit is (students and employees; dependents never count against it).
 */

const n = (v: unknown) => Number(v ?? 0);

/** Every unit of the networks matched by `where`, with its cards and stale photos counted by school. */
export async function unitHealthRows(tx: SqlExecutor, where: SQL): Promise<NetworkUnitHealth[]> {
  const rows = await tx.execute<Record<string, unknown>>(sql`
    with s as (
      select id, network_id, name, status::text as status, member_limit, extract(day from now() - created_at)::int as age_days
        from app.schools where network_id is not null and ${where}
    ),
    mem as (
      select m.school_id, count(*)::int as members, count(*) filter (where m.account_id is not null)::int as activated
        from app.members m
       where m.school_id in (select id from s) and m.status = 'active' and m.kind in ('student', 'employee')
       group by m.school_id
    ),
    ph as (
      select p.school_id, count(*)::int as stale
        from app.member_photos p
       where p.school_id in (select id from s) and p.status = 'pending' and p.is_current
         and p.submitted_at < now() - make_interval(hours => ${ATTENTION.stalePhotoHours})
       group by p.school_id
    )
    select s.id, s.network_id, s.name, s.status, s.member_limit, s.age_days,
           coalesce(mem.members, 0) as members, coalesce(mem.activated, 0) as activated, coalesce(ph.stale, 0) as stale
      from s left join mem on mem.school_id = s.id left join ph on ph.school_id = s.id
     order by s.name`);
  return rows.map((r) => ({
    id: String(r.id), networkId: String(r.network_id), name: String(r.name), status: r.status as SchoolStatus, members: n(r.members),
    memberLimit: n(r.member_limit), activated: n(r.activated), stalePhotos: n(r.stale), ageDays: n(r.age_days),
  }));
}

/** The list of networks with who administers them, their cards against the limits and the units with a problem. */
export async function listNetworkOverview(viewer: SessionIdentity): Promise<NetworkOverviewRow[]> {
  return withUserTransaction(viewer, async (tx) => {
    const [networks, admins, invites, units] = await Promise.all([
      tx.execute<{ id: string; name: string; slug: string; status: NetworkRow["status"] }>(sql`select id, name, slug, status::text as status from app.networks order by name`),
      tx.execute<{ network_id: string; email: string; status: string }>(sql`
        select ra.network_id, a.email::text as email, a.status::text as status
          from app.role_assignments ra join app.accounts a on a.id = ra.account_id
         where ra.role = 'network_admin' and ra.status = 'active' and a.status in ('active', 'invited')
         order by a.email`),
      tx.execute<{ network_id: string; invites: number }>(sql`
        select network_id, count(*)::int as invites from app.role_invitations
         where role = 'network_admin' and status = 'pending' and expires_at > now() group by network_id`),
      unitHealthRows(executorOf(tx), sql`true`),
    ]);
    return networks.map((net) => {
      const mine = admins.filter((a) => a.network_id === net.id);
      const figures = networkFigures(units.filter((u) => u.networkId === net.id));
      return {
        ...net,
        units: figures.units,
        admins: mine.filter((a) => a.status === "active").length,
        adminEmails: mine.filter((a) => a.status === "active").map((a) => a.email),
        pendingInvites: mine.filter((a) => a.status === "invited").length + n(invites.find((i) => i.network_id === net.id)?.invites),
        members: figures.members,
        memberLimit: figures.memberLimit,
        problemUnits: figures.problems,
      };
    });
  });
}

/** One network's units with their numbers (the head of its page). */
export async function networkHealth(viewer: SessionIdentity, networkId: string): Promise<NetworkHealth> {
  return withUserTransaction(viewer, async (tx) => {
    const units = await unitHealthRows(executorOf(tx), sql`network_id = ${networkId}::uuid`);
    const figures = networkFigures(units);
    return { units, members: figures.members, memberLimit: figures.memberLimit, problemUnits: figures.problems };
  });
}

/** The last 10 audited changes of the network and of its current units, newest first (the super admin reads every audit row). */
export async function networkChanges(viewer: SessionIdentity, networkId: string): Promise<NetworkChange[]> {
  return withUserTransaction(viewer, async (tx) => {
    const rows = await tx.execute<{ id: string; at: string; action: string; actor_name: string | null; school_name: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null }>(sql`
      select l.id, l.created_at::text as at, l.action, a.full_name as actor_name, s.name as school_name,
             l.before, l.after, l.justification as reason
        from app.audit_logs l
        left join app.accounts a on a.id = l.actor_account_id
        left join app.schools s on l.entity = 'school' and s.id = l.entity_id
       where (l.entity = 'network' and l.entity_id = ${networkId}::uuid and l.action like 'network.%')
          or (l.entity = 'school' and l.action in ('school.status', 'support.school_update')
              and l.entity_id in (select id from app.schools where network_id = ${networkId}::uuid))
       order by l.created_at desc, l.seq desc
       limit 10`);
    return rows.map((r) => ({ id: r.id, at: r.at, action: r.action, actorName: r.actor_name, schoolName: r.school_name, before: r.before, after: r.after, reason: r.reason }));
  });
}
