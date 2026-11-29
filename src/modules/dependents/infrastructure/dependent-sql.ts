import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { RequestOutcome, ScopedHolder } from "../application/ports";
import { isAdultOn, layoutOf, pickSlot, type DependentDraft, type SlotFact } from "../domain/dependent";

/**
 * D144 — the request step, inside the caller's transaction (privileged store, or the integration
 * test harness). It never opens a transaction: the dependent member, the link, the slots, the audit
 * row and the notice commit together. Personal data (names, e-mails, CPF) never goes into the audit.
 */

export const json = (value: object) => sql`${JSON.stringify(value)}::text::jsonb`;

type HolderRow = {
  id: string; school_id: string; kind: "student" | "employee" | "dependent"; status: string; school_name: string; client_kind: string;
  enabled: boolean; free: number; paid: number; today: string;
};

/**
 * The holder card, locked (two requests of one holder never choose the same slot): the card must be
 * the actor's own, a student or employee, active, in a school with dependents on.
 */
async function lockHolder(tx: SqlExecutor, holder: ScopedHolder): Promise<HolderRow | null> {
  const [row] = await tx.execute<HolderRow>(sql`
    select m.id, m.school_id, m.kind::text as kind, m.status::text as status, s.name as school_name, s.kind::text as client_kind,
           coalesce(st.dependents_enabled, false) as enabled, coalesce(st.free_dependents, 0)::int as free, coalesce(st.paid_slots, 0)::int as paid,
           (now() at time zone s.time_zone)::date::text as today
      from app.members m
      join app.schools s on s.id = m.school_id
      left join app.school_settings st on st.school_id = m.school_id
     where m.id = ${holder.memberId} and m.school_id = ${holder.schoolId} and m.account_id = ${holder.accountId}
       for update of m`);
  return row ?? null;
}

/** The slots of the school layout the holder is missing (an employee has none yet, a school may have changed its layout). Never deletes. */
async function ensureSlots(tx: SqlExecutor, holder: HolderRow): Promise<void> {
  const { free, paid } = layoutOf(holder.free, holder.paid);
  if (free + paid === 0) return;
  await tx.execute(sql`
    insert into app.dependent_slots (holder_member_id, school_id, holder_kind, slot_index, slot_type)
    select ${holder.id}, ${holder.school_id}, ${holder.kind}::app.member_kind, i, case when i <= ${free} then 'free'::app.slot_type else 'paid'::app.slot_type end
      from generate_series(1, ${free + paid}::int) as i
    on conflict (holder_member_id, slot_index) do nothing`);
}

async function slotFacts(tx: SqlExecutor, holderId: string): Promise<SlotFact[]> {
  const rows = await tx.execute<{ id: string; slot_index: number; slot_type: "free" | "paid"; live: boolean; locked: boolean; locked_until: string | null }>(sql`
    select s.id, s.slot_index::int as slot_index, s.slot_type::text as slot_type,
           exists (select 1 from app.dependent_links l where l.slot_id = s.id and l.status in ('pending', 'approved')) as live,
           (s.cpf_locked_until is not null and s.cpf_locked_until > now()) as locked, s.cpf_locked_until::text as locked_until
      from app.dependent_slots s where s.holder_member_id = ${holderId} order by s.slot_index`);
  return rows.map((r) => ({ id: r.id, index: r.slot_index, type: r.slot_type, live: r.live, locked: r.locked, lockedUntil: r.locked_until }));
}

type CpfRow = { id: string; kind: "student" | "employee" | "dependent"; link_status: string | null; link_holder_id: string | null };

/** The member of this school with this CPF, with the status and holder of its dependent link. */
async function memberByCpf(tx: SqlExecutor, schoolId: string, digest: string): Promise<CpfRow | undefined> {
  const [row] = await tx.execute<CpfRow>(sql`
    select m.id, m.kind::text as kind, l.status::text as link_status, l.holder_member_id as link_holder_id
      from app.members m
      left join app.dependent_links l on l.member_id = m.id
     where m.school_id = ${schoolId} and m.cpf_digest = ${digest}
       for update of m`);
  return row;
}

/**
 * A different holder asks for a person who was a dependent of someone else: (school_id, cpf_digest) is unique,
 * so the old card cannot stay under that CPF. It is detached (random digest, no e-mail, no login, cancelled)
 * and keeps its history and its sealed CPF for the retention clock; the new request gets a brand-new card.
 */
async function detachOldCard(tx: SqlExecutor, schoolId: string, memberId: string): Promise<void> {
  await tx.execute(sql`
    update app.members
       set cpf_digest = encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), email = null, account_id = null, status = 'cancelled'
     where id = ${memberId} and school_id = ${schoolId} and kind = 'dependent'`);
}

/** An e-mail to every staff address of the school (coordination and secretaria, at most 10); nothing when none is active. */
async function queueStaffNotice(tx: SqlExecutor, holder: HolderRow, memberId: string, adult: boolean): Promise<void> {
  await tx.execute(sql`
    insert into app.outbox (topic, payload, dedupe_key)
    select 'email.notice',
           jsonb_build_object('kind', 'dependent_requested', 'to', jsonb_agg(e.email),
             'data', jsonb_build_object('schoolName', ${holder.school_name}::text, 'clientKind', ${holder.client_kind}::text, 'adult', ${adult ? "true" : "false"}::text)),
           concat('dependent_requested:', ${memberId}::text, ':', gen_random_uuid())
      from (
        select distinct a.email::text as email
          from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
         where ra.school_id = ${holder.school_id} and ra.status = 'active' and ra.role in ('school_admin', 'school_staff')
         limit 10) e
    having count(*) > 0`);
}

export async function requestDependentSql(tx: SqlExecutor, actor: ScopedHolder, draft: DependentDraft, cpf: { digest: string; sealed: string }): Promise<RequestOutcome> {
  const holder = await lockHolder(tx, actor);
  if (!holder || (holder.kind !== "student" && holder.kind !== "employee") || holder.status !== "active") return { kind: "holder_inactive" };
  if (!holder.enabled) return { kind: "not_enabled" };
  // The use case parsed with the day it read earlier; the day in this transaction decides.
  const adult = isAdultOn(draft.birthDate, holder.today);
  if (adult && !draft.email) return { kind: "email_required" };
  const email = adult ? draft.email : null;

  await ensureSlots(tx, holder);
  const choice = pickSlot(await slotFacts(tx, holder.id));
  if (choice.kind === "locked") return { kind: "slot_locked", until: choice.until };
  if (choice.kind !== "slot") return { kind: choice.kind };

  const existing = await memberByCpf(tx, holder.school_id, cpf.digest);
  if (existing && existing.kind !== "dependent") return { kind: "cpf_holder" };
  if (existing && (existing.link_status === "pending" || existing.link_status === "approved")) return { kind: "cpf_dependent" };
  // Only the same holder gets the old card back; anybody else starts clean (no history, new member code).
  const reuse = existing && existing.link_holder_id === holder.id ? existing : null;
  if (existing && !reuse) await detachOldCard(tx, holder.school_id, existing.id);

  let memberId: string;
  if (!reuse) {
    const [created] = await tx.execute<{ id: string }>(sql`
      insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date, email)
      values (${holder.school_id}, 'dependent', ${draft.fullName}, ${cpf.digest}, ${cpf.sealed}, ${draft.birthDate}::date, ${email})
      returning id`);
    if (!created) throw new Error("dependent member insert returned no row");
    memberId = created.id;
    await tx.execute(sql`
      insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship, relationship_note)
      values (${memberId}, ${holder.school_id}, ${choice.slotId}, ${holder.id}, ${draft.relationship}::app.relationship, ${draft.relationshipNote})`);
  } else {
    // The same holder asking again reuses the card (the login of an old approval is cut).
    memberId = reuse.id;
    await tx.execute(sql`
      update app.members set status = 'active', full_name = ${draft.fullName}, birth_date = ${draft.birthDate}::date, email = ${email}, account_id = null
       where id = ${memberId} and school_id = ${holder.school_id}`);
    await tx.execute(sql`
      update app.dependent_links
         set status = 'pending', slot_id = ${choice.slotId}, relationship = ${draft.relationship}::app.relationship,
             relationship_note = ${draft.relationshipNote}
       where member_id = ${memberId} and school_id = ${holder.school_id}`);
  }

  await tx.execute(sql`select app.write_audit('dependent.requested', 'dependent', ${memberId}::uuid, ${holder.school_id}::uuid, null, null,
    ${json({ member_id: memberId, holder_member_id: holder.id, slot_id: choice.slotId, relationship: draft.relationship })}, null)`);
  await queueStaffNotice(tx, holder, memberId, adult);
  return { kind: "created", memberId, adult };
}
