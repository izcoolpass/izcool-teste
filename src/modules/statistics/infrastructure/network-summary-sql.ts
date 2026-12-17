import { sql } from "drizzle-orm";
import { networkFigures, REPORT_TIME_ZONE, unitHealthRows } from "@/modules/tenancy";
import { decimalStringToCents } from "@/shared/domain/money";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { networkSummaryNotice } from "../domain/network-summary";
import { monthStart } from "../domain/report-month";
import { n } from "./sql-window";

/**
 * D181: the month's summary for each network's active administrators whose switch is on (no row = on). The marker
 * insert (ON CONFLICT DO NOTHING) decides who is new, so a second run notifies nobody who was already told.
 * Networks without units get nothing. Returns how many accounts were newly notified.
 */
export async function queueNetworkSummariesSql(tx: SqlExecutor, { month, label }: { month: string; label: string }): Promise<number> {
  const first = monthStart(month);
  const [networks, units, uses] = await Promise.all([
    tx.execute<{ id: string; name: string }>(sql`select id, name from app.networks where status = 'active'`),
    unitHealthRows(tx, sql`true`),
    // The month in São Paulo time: from its first midnight up to the next month's.
    tx.execute<{ network_id: string; uses: number; saved: string }>(sql`
      select s.network_id, count(*)::int as uses, coalesce(sum(r.saved_amount), 0)::text as saved
        from app.redemptions r join app.schools s on s.id = r.school_id
       where s.network_id is not null and r.status = 'approved'
         and r.created_at >= (${first}::date::timestamp at time zone ${REPORT_TIME_ZONE})
         and r.created_at < ((${first}::date + interval '1 month')::timestamp at time zone ${REPORT_TIME_ZONE})
       group by s.network_id`),
  ]);
  const items = networks.flatMap((net) => {
    const mine = units.filter((u) => u.networkId === net.id);
    const figures = networkFigures(mine);
    if (figures.units === 0) return [];
    const used = uses.find((u) => u.network_id === net.id);
    const notice = networkSummaryNotice(net.name, label, { units: figures.units, members: figures.members, uses: n(used?.uses), savedCents: decimalStringToCents(used?.saved ?? "0"), problems: figures.problems });
    return [{ network_id: net.id, ...notice }];
  });
  if (items.length === 0) return 0;
  const [row] = await tx.execute(sql`
    with input as (
      select * from jsonb_to_recordset(${JSON.stringify(items)}::text::jsonb) as x(network_id uuid, title text, body text)
    ), eligible as (
      select ra.account_id, i.network_id, i.title, i.body
        from input i
        join app.role_assignments ra on ra.network_id = i.network_id and ra.role = 'network_admin' and ra.status = 'active'
        join app.accounts a on a.id = ra.account_id and a.status = 'active'
        left join app.network_notice_prefs p on p.account_id = ra.account_id and p.network_id = ra.network_id
       where coalesce(p.monthly_summary, true)
    ), fresh as (
      insert into app.network_monthly_notices (report_month, account_id, network_id)
      select ${first}::date, e.account_id, e.network_id from eligible e
      on conflict do nothing
      returning account_id, network_id
    ), notified as (
      insert into app.notifications (account_id, kind, title, body, deep_link)
      select f.account_id, 'network_monthly_summary', e.title, e.body, '/rede/relatorio'
        from fresh f join eligible e on e.account_id = f.account_id and e.network_id = f.network_id
      returning id
    )
    select count(*)::int as notices from notified`);
  return n(row?.notices);
}
