import { sql } from "drizzle-orm";
import { clientTerms, type ClientKind } from "@/shared/domain/client-terms";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { photoNoticeCopy } from "../domain/photo-notice";
import type { MemberKind, MissingPhoto } from "../domain/verdict";
import { missingPhotoSql } from "./counter-facts";

/**
 * D178 — one notice round per card per 7 days after a counter refusal for the photo: the person (and
 * guardians) through `notify_card`, the institution's active coordinators like the courtesy notice
 * (member_id stays null: the staff inbox shows only those). The state is re-read here, so a photo
 * approved since the lookup sends nothing. Returns whether a round was sent.
 */
export async function notifyMissingPhotoSql(tx: SqlExecutor, memberId: string): Promise<boolean> {
  const [card] = await tx.execute<{ school_id: string; kind: MemberKind; client_kind: ClientKind; state: MissingPhoto | null } & Record<string, unknown>>(sql`
    select m.school_id, m.kind::text as kind, s.kind::text as client_kind, ${missingPhotoSql(sql`m.id`)} as state
      from app.members m join app.schools s on s.id = m.school_id
     where m.id = ${memberId} and m.status = 'active'`);
  if (!card?.state) return false;
  const claimed = await tx.execute(sql`
    insert into app.counter_photo_notices (member_id) values (${memberId})
    on conflict (member_id) do update set notified_at = now()
      where counter_photo_notices.notified_at <= now() - interval '7 days'
    returning member_id`);
  if (claimed.length === 0) return false;
  // A dependent has its own page: the member page answers 404 for one.
  const page = `/instituicao/${card.kind === "dependent" ? "dependentes" : "membros"}/${memberId}`;
  const copy = photoNoticeCopy(card.state, clientTerms(card.client_kind).org);
  await tx.execute(sql`select app_private.notify_card(${memberId}::uuid, 'photo_needed'::app.notification_kind, ${copy.person.title}, ${copy.person.body}, '/carteirinha/foto')`);
  await tx.execute(sql`
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
    select ra.account_id, ${card.school_id}::uuid, 'counter_photo_refused', ${copy.school.title}, ${copy.school.body}, ${page}
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.school_id = ${card.school_id}::uuid and ra.role = 'school_admin' and ra.status = 'active'`);
  return true;
}
