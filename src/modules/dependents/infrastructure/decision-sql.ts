import { sql, type SQL } from "drizzle-orm";
import { firstName } from "@/modules/guardianship";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type {
  ApproveOutcome, DependentLogin, InviteContact, InviteOutcome, PendingContact, ReactivateOutcome, RejectOutcome, RemoveBy, RemoveOutcome, ScopedStaff,
} from "../application/ports";
import { isAdultOn } from "../domain/dependent";
import { removalNotices } from "../domain/notices";
import { json } from "./dependent-sql";

/**
 * D144 — decisions on a request (approve, reject), removals, reactivation and the access invite of an adult,
 * inside the caller's transaction. The request is locked together with the dependent card; every statement is
 * scoped to the actor's school. Personal data never goes into the audit; the removal reason is the audit justification.
 */

type LinkRow = {
  member_id: string; holder_member_id: string; status: string; relationship: string; own: boolean;
  full_name: string; email: string | null; birth_date: string; account_id: string | null; member_status: string;
  school_name: string; client_kind: string; today: string; enabled: boolean; holder_status: string; holder_account_id: string | null;
};

/** The link of THIS school with its dependent and holder, locked (`lock = false` for the staff's read-only session, which may not lock). `own`: the actor is the holder or the dependent, or the holder is in their household (D99). */
async function lockLink(tx: SqlExecutor, schoolId: string, memberId: string, extra: SQL, lock = true): Promise<LinkRow | undefined> {
  const [row] = await tx.execute<LinkRow>(sql`
    select l.member_id, l.holder_member_id, l.status::text as status, l.relationship::text as relationship,
           (l.holder_member_id in (select app.my_household_member_ids()) or l.member_id in (select app.my_household_member_ids())) as own,
           d.full_name, d.email::text as email, d.birth_date::text as birth_date, d.account_id, d.status::text as member_status,
           s.name as school_name, s.kind::text as client_kind, (now() at time zone s.time_zone)::date::text as today,
           coalesce(st.dependents_enabled, false) as enabled, h.status::text as holder_status, h.account_id as holder_account_id
      from app.dependent_links l
      join app.members d on d.id = l.member_id and d.school_id = l.school_id
      join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id
      join app.schools s on s.id = l.school_id
      left join app.school_settings st on st.school_id = l.school_id
     where l.member_id = ${memberId} and l.school_id = ${schoolId} and ${extra}
       ${lock ? sql`for update of l, d` : sql``}`);
  return row;
}

/** The refusals that need no login: the use case runs them before it creates an Auth user, so a refusal leaves nothing behind. */
function approveRefusal(row: Pick<LinkRow, "own" | "holder_status" | "enabled" | "member_status">): Exclude<ApproveOutcome, "ok"> | null {
  if (row.own) return "own_household";
  if (row.holder_status !== "active") return "holder_inactive";
  if (!row.enabled) return "not_enabled";
  if (row.member_status !== "active") return "card_inactive";
  return null;
}

function inviteRefusal(row: LinkRow): Exclude<InviteOutcome, "ok"> | null {
  if (row.own) return "own_household";
  if (row.holder_status !== "active") return "holder_inactive";
  if (!isAdultOn(row.birth_date, row.today)) return "not_adult";
  if (row.account_id) return "has_login";
  return null;
}

/** What the use case needs before it prepares an adult's login: the pending request of this school, with the cheap refusals already applied. */
export async function pendingContactSql(tx: SqlExecutor, schoolId: string, memberId: string): Promise<PendingContact | null> {
  const row = await lockLink(tx, schoolId, memberId, sql`l.status = 'pending'`, false);
  return row ? { fullName: row.full_name, email: row.email, adult: isAdultOn(row.birth_date, row.today), refusal: approveRefusal(row) } : null;
}

/** An approved dependent of this school, before the staff types an e-mail for an access invite. */
export async function inviteContactSql(tx: SqlExecutor, schoolId: string, memberId: string): Promise<InviteContact | null> {
  const row = await lockLink(tx, schoolId, memberId, sql`l.status = 'approved'`, false);
  return row ? { fullName: row.full_name, refusal: inviteRefusal(row) } : null;
}

/** A notice to the holder's CURRENT address, read at decision time; the dependent is named by first name only. */
async function queueHolderNotice(tx: SqlExecutor, kind: "dependent_approved" | "dependent_rejected", row: LinkRow, reason: string | null): Promise<void> {
  if (!row.holder_account_id) return;
  await tx.execute(sql`
    insert into app.outbox (topic, payload, dedupe_key)
    select 'email.notice',
           jsonb_build_object('kind', ${kind}::text, 'to', a.email::text,
             'data', jsonb_build_object('dependentFirstName', ${firstName(row.full_name)}::text, 'schoolName', ${row.school_name}::text,
                                        'clientKind', ${row.client_kind}::text, 'reason', ${reason ?? ""}::text)),
           concat(${kind}::text, ':', ${row.member_id}::text, ':', gen_random_uuid())
      from app.accounts a where a.id = ${row.holder_account_id}`);
}

/** D160 — inbox notices (kind `dependent_removed`) to the holder and to the dependent's own login; one per account, first name only. */
async function queueRemovalNotices(tx: SqlExecutor, by: "institution" | "platform", schoolId: string, row: LinkRow, reason: string): Promise<void> {
  const { holder, dependent } = removalNotices(by, row.client_kind === "company" ? "company" : "school", firstName(row.full_name), reason);
  await tx.execute(sql`
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
    select distinct on (n.account_id) n.account_id, ${schoolId}::uuid, 'dependent_removed', left(n.title, 120), left(n.body, 500), n.link
      from (values (${row.holder_account_id}::uuid, ${holder.title}::text, ${holder.body}::text, ${holder.link}::text, 1),
                   (${row.account_id}::uuid, ${dependent.title}::text, ${dependent.body}::text, ${dependent.link}::text, 2)) as n(account_id, title, body, link, rank)
     where n.account_id is not null
     order by n.account_id, n.rank`);
}

/** Pending invites of this account are replaced (D114): a link that went to the wrong inbox stops working once the new one is delivered. */
async function replaceInvite(tx: SqlExecutor, accountId: string, memberId: string, fullName: string): Promise<void> {
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído: um novo convite foi enviado.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}`);
  await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key)
    select 'auth.invite', jsonb_build_object('account_id', a.id, 'email', a.email::text, 'full_name', ${fullName}::text),
           concat('invite:', a.id, ':d:', ${memberId}::text, ':', gen_random_uuid())
      from app.accounts a where a.id = ${accountId}`);
}

/** The adult's login: the account (created as invited when new), the card linked to it, the e-mail kept on the card. */
async function linkLogin(tx: SqlExecutor, schoolId: string, memberId: string, fullName: string, email: string, login: DependentLogin): Promise<"ok" | "account_has_card"> {
  const [taken] = await tx.execute(sql`select 1 from app.members where school_id = ${schoolId} and account_id = ${login.accountId} and id <> ${memberId}`);
  if (taken) return "account_has_card";
  if (login.plan.kind === "invite_new") {
    await tx.execute(sql`insert into app.accounts (id, full_name, email, status) values (${login.accountId}, ${fullName}, ${email}, 'invited') on conflict (id) do nothing`);
  }
  await tx.execute(sql`update app.members set account_id = ${login.accountId}, email = ${email} where id = ${memberId} and school_id = ${schoolId}`);
  return "ok";
}

/** An existing active account is told (D134); a new or invited one gets the invite from the outbox (D71: the link never shows on screen). */
async function queueLoginNotice(tx: SqlExecutor, row: Pick<LinkRow, "school_name" | "client_kind" | "full_name">, memberId: string, login: DependentLogin): Promise<void> {
  if (login.plan.kind === "activate") {
    await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key)
      select 'email.notice', jsonb_build_object('kind', 'dependent_linked', 'to', a.email::text,
               'data', jsonb_build_object('schoolName', ${row.school_name}::text, 'clientKind', ${row.client_kind}::text)),
             concat('dependent_linked:', ${memberId}::text, ':', gen_random_uuid())
        from app.accounts a where a.id = ${login.accountId}`);
  } else {
    await replaceInvite(tx, login.accountId, memberId, row.full_name);
  }
}

export async function approveDependentSql(tx: SqlExecutor, actor: ScopedStaff, memberId: string, login: DependentLogin | null): Promise<ApproveOutcome> {
  const row = await lockLink(tx, actor.schoolId, memberId, sql`true`);
  if (!row) return "not_found";
  if (row.status !== "pending") return "already_decided";
  const refused = approveRefusal(row);
  if (refused) return refused;

  const adult = isAdultOn(row.birth_date, row.today);
  // Turned 18 between the use case's read and this lock: no login was prepared, so decide nothing.
  if (adult && (!login || !row.email)) return "login_required";
  if (adult && login && row.email) {
    // Staff approving themselves as the adult dependent (their own login) is their own family (D99).
    if (login.accountId === actor.accountId) return "own_household";
    if ((await linkLogin(tx, actor.schoolId, memberId, row.full_name, row.email, login)) === "account_has_card") return "account_has_card";
  }

  await tx.execute(sql`update app.dependent_links set status = 'approved', decided_by = ${actor.accountId} where member_id = ${memberId} and school_id = ${actor.schoolId}`);
  await tx.execute(sql`select app.write_audit('dependent.approved', 'dependent', ${memberId}::uuid, ${actor.schoolId}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: row.holder_member_id, relationship: row.relationship, adult })}, null)`);
  await queueHolderNotice(tx, "dependent_approved", row, null);
  if (adult && login) await queueLoginNotice(tx, row, memberId, login);
  return "ok";
}

/** An approved adult dependent without a login: the staff types the e-mail and the same invite as the adult approval goes out. */
export async function inviteDependentSql(tx: SqlExecutor, actor: ScopedStaff, memberId: string, email: string, login: DependentLogin): Promise<InviteOutcome> {
  const row = await lockLink(tx, actor.schoolId, memberId, sql`l.status = 'approved'`);
  if (!row) return "not_found";
  const refused = inviteRefusal(row);
  if (refused) return refused;
  if (login.accountId === actor.accountId) return "own_household";
  if ((await linkLogin(tx, actor.schoolId, memberId, row.full_name, email, login)) === "account_has_card") return "account_has_card";
  await tx.execute(sql`select app.write_audit('dependent.invited', 'dependent', ${memberId}::uuid, ${actor.schoolId}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: row.holder_member_id })}, null)`);
  await queueLoginNotice(tx, row, memberId, login);
  return "ok";
}

/**
 * A dependent suspended with the holder (D18) comes back only by the school's decision: approved link, holder
 * active, never a dependent of the actor's own family (D99).
 */
export async function reactivateDependentSql(tx: SqlExecutor, actor: ScopedStaff, memberId: string): Promise<ReactivateOutcome> {
  const row = await lockLink(tx, actor.schoolId, memberId, sql`true`);
  if (!row) return "not_found";
  if (row.own) return "own_household";
  if (row.status !== "approved" || row.member_status !== "suspended") return "not_suspended";
  if (row.holder_status !== "active") return "holder_inactive";
  await tx.execute(sql`update app.members set status = 'active' where id = ${memberId} and school_id = ${actor.schoolId} and kind = 'dependent' and status = 'suspended'`);
  await tx.execute(sql`select app.write_audit('dependent.reactivated', 'dependent', ${memberId}::uuid, ${actor.schoolId}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: row.holder_member_id })}, null)`);
  return "ok";
}

export async function rejectDependentSql(tx: SqlExecutor, actor: ScopedStaff, memberId: string, reason: string): Promise<RejectOutcome> {
  const row = await lockLink(tx, actor.schoolId, memberId, sql`true`);
  if (!row) return "not_found";
  if (row.status !== "pending") return "already_decided";
  if (row.own) return "own_household";
  await tx.execute(sql`update app.dependent_links set status = 'rejected', rejection_reason = ${reason}, decided_by = ${actor.accountId}
    where member_id = ${memberId} and school_id = ${actor.schoolId}`);
  // D160: the reason is the audit justification, so the institution history shows it after a new request clears the link.
  await tx.execute(sql`select app.write_audit('dependent.rejected', 'dependent', ${memberId}::uuid, ${actor.schoolId}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: row.holder_member_id, relationship: row.relationship })}, ${reason})`);
  await queueHolderNotice(tx, "dependent_rejected", row, reason);
  return "ok";
}

/**
 * The holder removes their own dependent (the card must be theirs: ownership check against IDOR), or the
 * staff removes one of THEIR school, or the super admin one of the school in the form (not of their own
 * family, D99). Pending or approved only. The slot keeps its lock: the trigger only cancels the dependent card.
 * D160: a removal by the institution or the platform tells the holder and the dependent's own login, if any.
 */
export async function removeDependentSql(tx: SqlExecutor, by: RemoveBy, memberId: string, reason: string): Promise<RemoveOutcome> {
  const schoolId = by.by === "holder" ? by.holder.schoolId : by.staff.schoolId;
  const scope = by.by === "holder"
    ? sql`l.holder_member_id = ${by.holder.memberId} and exists (select 1 from app.members x where x.id = l.holder_member_id and x.account_id = ${by.holder.accountId})`
    : sql`true`;
  const row = await lockLink(tx, schoolId, memberId, scope);
  if (!row || (row.status !== "pending" && row.status !== "approved")) return "not_found";
  if (by.by !== "holder" && row.own) return "own_household";

  await tx.execute(sql`update app.dependent_links set status = 'removed' where member_id = ${memberId} and school_id = ${schoolId}`);
  if (row.account_id) {
    // An invite still waiting no longer leads anywhere.
    await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído: o dependente foi removido.'
      where topic = 'auth.invite' and status = 'pending' and dedupe_key like ${`invite:${row.account_id}:d:${memberId}%`}`);
  }
  await tx.execute(sql`select app.write_audit('dependent.removed', 'dependent', ${memberId}::uuid, ${schoolId}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: row.holder_member_id, relationship: row.relationship, from_status: row.status, by: by.by })}, ${reason})`);
  if (by.by !== "holder") await queueRemovalNotices(tx, by.by === "platform" ? "platform" : "institution", schoolId, row, reason);
  return "ok";
}
