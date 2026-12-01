import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { PUSH_SOURCES, shapeSources, STORE_PUSH_SOURCES, sumCounters, type PushCounters, type PushData, type PushDevices, type PushSchoolRow, type PushSource, type PushSourceRow } from "../domain/push";
import type { StatisticsScope } from "../domain/statistics";
import { inCurrent, n, scoped, type Win } from "./sql-window";

/**
 * D155. `guard` is the SQL check of the caller (app.is_super_admin(), or an id in app.managed_school_ids() /
 * app.owned_partner_ids(): they read the JWT subject the privileged transaction sets), so a caller outside the scope
 * reads zero rows. Fixed number of statements: nothing runs per row.
 */

/** The sends in the window with their counters and the notices read in the inbox, grouped by source. */
export async function sendsBySourceSql(tx: SqlExecutor, w: Win, where: SQL, wanted: readonly PushSource[] = PUSH_SOURCES): Promise<PushSourceRow[]> {
  const rows = await tx.execute<Record<string, unknown>>(sql`
    with s as (select * from app.notification_sends s where ${where} and ${inCurrent(sql`s.created_at`, w)}),
         r as (select nn.send_id, count(*)::int as c from app.notifications nn
                where nn.send_id in (select id from s) and nn.read_at is not null group by nn.send_id)
    select s.source, count(*)::int as sends, sum(s.recipients)::int as recipients, sum(s.push_queued)::int as push_queued, sum(s.skipped_cap)::int as skipped_cap,
           sum(s.devices_targeted)::int as devices_targeted, sum(s.delivered)::int as delivered, sum(s.failed)::int as failed, sum(s.removed)::int as removed,
           sum(s.displayed)::int as displayed, sum(s.clicked)::int as clicked, coalesce(sum(r.c), 0)::int as read_in_inbox
      from s left join r on r.send_id = s.id
     group by s.source`);
  return shapeSources(
    rows.map((r): { source: string } & PushCounters => ({
      source: String(r.source), sends: n(r.sends), recipients: n(r.recipients), pushQueued: n(r.push_queued), skippedCap: n(r.skipped_cap),
      devicesTargeted: n(r.devices_targeted), delivered: n(r.delivered), failed: n(r.failed), removed: n(r.removed), displayed: n(r.displayed),
      clicked: n(r.clicked), readInInbox: n(r.read_in_inbox),
    })),
    wanted,
  );
}

/** Active accounts, those with a device and those with promotions off; `accountFilter` narrows to accounts with an active card in some schools. */
export async function devicesSql(tx: SqlExecutor, guard: SQL, accountFilter: SQL | null): Promise<PushDevices> {
  const [r] = await tx.execute(sql`
    with acc as (select a.id, a.notification_prefs from app.accounts a
                  where a.status = 'active' and (${guard})
                    and ${accountFilter ? sql`exists (select 1 from app.members m where m.account_id = a.id and m.status = 'active' and ${accountFilter})` : sql`true`}),
         dev as (select p.account_id, count(*)::int as c from app.push_subscriptions p where p.account_id in (select id from acc) group by p.account_id)
    select coalesce((select sum(c) from dev), 0)::int as devices, (select count(*) from dev)::int as with_device, (select count(*) from acc)::int as active,
           (select count(*) from acc where acc.notification_prefs ->> 'promotions' = 'false')::int as promotions_off`);
  return { devices: n(r?.devices), accountsWithDevice: n(r?.with_device), activeAccounts: n(r?.active), promotionsOff: n(r?.promotions_off) };
}

/** Top 10 schools by push delivered in the window. */
export async function topSchoolsSql(tx: SqlExecutor, w: Win, guard: SQL): Promise<PushSchoolRow[]> {
  const rows = await tx.execute<Record<string, unknown>>(sql`
    select sc.id, sc.name, count(*)::int as sends, sum(s.delivered)::int as delivered, sum(s.clicked)::int as clicked
      from app.notification_sends s join app.schools sc on sc.id = s.school_id
     where (${guard}) and ${inCurrent(sql`s.created_at`, w)}
     group by sc.id, sc.name
     order by delivered desc, sc.name limit 10`);
  return rows.map((r) => ({ id: String(r.id), name: String(r.name), sends: n(r.sends), delivered: n(r.delivered), clicked: n(r.clicked) }));
}

/** Super admin: the platform, or one client when `scope` is set. The guard is `app.is_super_admin()`. */
export async function platformPushSql(tx: SqlExecutor, w: Win, scope: StatisticsScope | null): Promise<PushData> {
  const guard = sql`app.is_super_admin()`;
  const [sources, devices, topSchools] = await Promise.all([
    // A store view lists only the sources a store can have (its offers), like the store's own page.
    sendsBySourceSql(tx, w, sql`${guard} and ${scoped(scope, sql`s.school_id`, sql`s.partner_id`)}`, scope?.kind === "loja" ? STORE_PUSH_SOURCES : PUSH_SOURCES),
    // Devices now: a store has no devices of its own, so the block is hidden for a store view.
    scope?.kind === "loja" ? Promise.resolve(null) : devicesSql(tx, guard, scope ? scoped(scope, sql`m.school_id`, sql`null`) : null),
    scope ? Promise.resolve([]) : topSchoolsSql(tx, w, guard),
  ]);
  return { totals: sumCounters(sources), sources, devices, topSchools };
}

/** A school: its sends and the devices of accounts with an active card in it. The guard is `managed_school_ids()`. */
export async function schoolPushSql(tx: SqlExecutor, w: Win, schoolId: string): Promise<PushData> {
  const guard = sql`${schoolId}::uuid in (select app.managed_school_ids())`;
  const [sources, devices] = await Promise.all([
    sendsBySourceSql(tx, w, sql`s.school_id = ${schoolId}::uuid and ${guard}`),
    devicesSql(tx, guard, sql`m.school_id = ${schoolId}::uuid`),
  ]);
  return { totals: sumCounters(sources), sources, devices, topSchools: [] };
}

/** A store: the push of its offers. The guard is `owned_partner_ids()`, the function every store policy uses. */
export async function storePushSql(tx: SqlExecutor, w: Win, partnerId: string): Promise<PushData> {
  const sources = await sendsBySourceSql(tx, w, sql`s.partner_id = ${partnerId}::uuid and ${partnerId}::uuid in (select app.owned_partner_ids())`, STORE_PUSH_SOURCES);
  return { totals: sumCounters(sources), sources, devices: null, topSchools: [] };
}
