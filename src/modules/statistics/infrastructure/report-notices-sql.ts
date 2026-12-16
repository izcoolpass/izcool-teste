import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { monthStart } from "../domain/report-month";
import { n } from "./sql-window";

/**
 * D153: the marker, the notification, the e-mail (outbox) and the audit row, in the caller's transaction. The marker
 * insert (ON CONFLICT DO NOTHING) decides who is new, so a second run notifies nobody who was already told.
 * Returns how many accounts were newly notified.
 */
export async function queueNoticesSql(tx: SqlExecutor, { month, label, title, body }: { month: string; label: string; title: string; body: string }): Promise<number> {
  const first = monthStart(month);
  const [row] = await tx.execute(sql`
    with eligible as (
      select distinct ra.account_id, a.email::text as email, case ra.role when 'school_admin' then 'escola' else 'parceiro' end as area
        from app.role_assignments ra
        join app.accounts a on a.id = ra.account_id and a.status = 'active'
       where ra.status = 'active' and (
               (ra.role = 'school_admin' and exists (select 1 from app.schools s where s.id = ra.school_id and s.status in ('trial', 'active')))
            or (ra.role = 'partner_owner' and exists (select 1 from app.partners p where p.id = ra.partner_id and p.status = 'active')))
    ), fresh as (
      insert into app.monthly_report_notices (report_month, account_id, area)
      select ${first}::date, e.account_id, e.area from eligible e
      on conflict do nothing
      returning account_id, area
    ), notified as (
      insert into app.notifications (account_id, kind, title, body, deep_link)
      select f.account_id, 'monthly_report', ${title}::text, ${body}::text, case f.area when 'escola' then '/instituicao/estatisticas' else '/parceiro/estatisticas' end
        from fresh f
      returning id
    ), mailed as (
      insert into app.outbox (topic, payload, dedupe_key)
      select 'email.notice',
             jsonb_build_object('kind', 'monthly_report', 'to', e.email, 'data', jsonb_build_object('month', ${label}::text, 'area', f.area)),
             concat('monthly_report:', ${month}::text, ':', f.area, ':', f.account_id)
        from fresh f join eligible e on e.account_id = f.account_id and e.area = f.area
      returning id
    )
    select (select count(*) from fresh)::int as accounts, (select count(*) from notified)::int as notices, (select count(*) from mailed)::int as mails`);
  const accounts = n(row?.accounts);
  if (accounts > 0) {
    await tx.execute(sql`
      select app.write_audit('monthly_report.queued', 'monthly_report', null, null, null, null,
             jsonb_build_object('month', ${month}::text, 'accounts', ${accounts}::int), null)`);
  }
  return accounts;
}
