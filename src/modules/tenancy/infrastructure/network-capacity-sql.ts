import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { ATTENTION } from "../domain/network-health";

/**
 * D181, the daily step: a unit of a network at or above ATTENTION.capacityRatio of its member limit, with no row for its
 * current network, gets the row and ONE notice to the network's administrators whose switch is on (no row = on).
 * A unit that dropped below, was closed or moved to another network loses its row, so a later crossing notifies again.
 * Cards are counted as the limit is (students and employees, active). Idempotent: a second run changes nothing.
 */
export async function notifyNetworkCapacitySql(tx: SqlExecutor): Promise<{ notified: number; cleared: number }> {
  const near = sql`
    near as (
      select s.id as school_id, s.network_id, s.name, s.member_limit, m.members
        from app.schools s
        join (select school_id, count(*)::int as members from app.members
               where status = 'active' and kind in ('student', 'employee') group by school_id) m on m.school_id = s.id
       where s.network_id is not null and s.status in ('trial', 'active') and s.member_limit > 0
         and m.members >= s.member_limit * ${ATTENTION.capacityRatio}::numeric
    )`;
  const cleared = await tx.execute<{ school_id: string }>(sql`
    with ${near}
    delete from app.network_capacity_notices c
     where not exists (select 1 from near where near.school_id = c.school_id and near.network_id = c.network_id)
    returning c.school_id`);
  const [row] = await tx.execute<{ notices: number }>(sql`
    with ${near}, fresh as (
      insert into app.network_capacity_notices (school_id, network_id)
      select school_id, network_id from near
      on conflict (school_id) do nothing
      returning school_id, network_id
    ), notified as (
      insert into app.notifications (account_id, kind, title, body, deep_link)
      select ra.account_id, 'network_capacity', left('Limite de membros perto do fim: ' || near.name, 120),
             left(near.name || ' usa ' || near.members || ' de ' || near.member_limit || ' carteirinhas do plano. Ao chegar ao limite, a instituição não cadastra mais membros.', 500),
             '/rede/unidades/' || near.school_id
        from fresh f
        join near on near.school_id = f.school_id
        join app.networks nw on nw.id = f.network_id and nw.status = 'active'
        join app.role_assignments ra on ra.network_id = f.network_id and ra.role = 'network_admin' and ra.status = 'active'
        join app.accounts a on a.id = ra.account_id and a.status = 'active'
        left join app.network_notice_prefs p on p.account_id = ra.account_id and p.network_id = ra.network_id
       where coalesce(p.capacity, true)
      returning id
    )
    select count(*)::int as notices from notified`);
  return { notified: Number(row?.notices ?? 0), cleared: cleared.length };
}
