import "server-only";
import { sql } from "drizzle-orm";
import { maskEmail } from "@/modules/guardianship";
import { maskedCpfOf } from "@/modules/membership";
import type { ClientKind } from "@/shared/domain/client-terms";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { HolderActor, OwnDependent, OwnDependentsView, PendingDependent } from "../application/ports";
import { isAdultOn, slotViews, type DependentRelationship, type SlotRow } from "../domain/dependent";

/**
 * Read side, as the viewer's session: RLS keeps the holder to their own slots and household and the staff
 * to the schools they manage; the explicit ids are the ownership check on top. A fixed number of
 * statements per list, never one per row.
 */

type Row = {
  slot_index: number | null; slot_type: string | null; locked: boolean | null; locked_until: string | null;
  member_id: string | null; full_name: string | null; birth_date: string | null; relationship: DependentRelationship | null; relationship_note: string | null;
  status: string | null; rejection_reason: string | null; requested_at: string | null; has_login: boolean | null;
};

const LINK_COLUMNS = sql.raw(`d.id as member_id, d.full_name, d.birth_date::text as birth_date, l.relationship::text as relationship, l.relationship_note,
  l.status::text as status, l.rejection_reason, l.requested_at::text as requested_at, (d.account_id is not null) as has_login`);

function toOwn(r: Row): OwnDependent {
  return {
    memberId: r.member_id!, fullName: r.full_name!, birthDate: r.birth_date!, relationship: r.relationship!, relationshipNote: r.relationship_note,
    status: r.status === "approved" ? "approved" : r.status === "rejected" ? "rejected" : "pending", rejectionReason: r.rejection_reason,
    requestedAt: r.requested_at!, hasLogin: Boolean(r.has_login),
  };
}

/** The holder's own page: the slots with their state and every dependent they asked for (removed ones are history, not listed). Null for anything but the holder's own card. */
export async function listOwnDependents(actor: HolderActor): Promise<OwnDependentsView | null> {
  if (!actor.memberId || !actor.schoolId) return null;
  const { memberId, schoolId, accountId } = { memberId: actor.memberId, schoolId: actor.schoolId, accountId: actor.accountId };
  return withUserTransaction({ accountId, requestIp: actor.requestIp ?? undefined }, async (tx) => {
    const [[head], slots, rejected] = await Promise.all([
      tx.execute<{ enabled: boolean; free: number; paid: number; whatsapp: string | null; client_kind: ClientKind }>(sql`
        select coalesce(st.dependents_enabled, false) as enabled, coalesce(st.free_dependents, 0)::int as free, coalesce(st.paid_slots, 0)::int as paid,
               st.whatsapp_number as whatsapp, s.kind::text as client_kind
          from app.members m join app.schools s on s.id = m.school_id left join app.school_settings st on st.school_id = m.school_id
         where m.id = ${memberId} and m.school_id = ${schoolId} and m.account_id = ${accountId} and m.kind in ('student', 'employee')`),
      tx.execute<Row>(sql`
        select sl.slot_index::int as slot_index, sl.slot_type::text as slot_type, (sl.cpf_locked_until is not null and sl.cpf_locked_until > now()) as locked,
               sl.cpf_locked_until::text as locked_until, ${LINK_COLUMNS}
          from app.dependent_slots sl
          left join app.dependent_links l on l.slot_id = sl.id and l.status in ('pending', 'approved')
          left join app.members d on d.id = l.member_id
         where sl.holder_member_id = ${memberId} and sl.school_id = ${schoolId}
         order by sl.slot_index`),
      tx.execute<Row>(sql`
        select null::int as slot_index, null::text as slot_type, null::boolean as locked, null::text as locked_until, ${LINK_COLUMNS}
          from app.dependent_links l join app.members d on d.id = l.member_id
         where l.holder_member_id = ${memberId} and l.school_id = ${schoolId} and l.status = 'rejected'
         order by l.requested_at desc limit 20`),
    ]);
    if (!head) return null;
    const rows: SlotRow[] = slots.map((r) => ({
      index: Number(r.slot_index), type: r.slot_type === "paid" ? "paid" : "free", locked: Boolean(r.locked), lockedUntil: r.locked_until,
      occupant: r.member_id ? { memberId: r.member_id, status: r.status === "approved" ? "approved" : "pending" } : null,
    }));
    return {
      enabled: head.enabled, clientKind: head.client_kind === "company" ? "company" : "school", schoolWhatsapp: head.whatsapp,
      slots: slotViews({ free: head.free, paid: head.paid }, rows), dependents: [...slots, ...rejected].filter((r) => r.member_id).map(toOwn),
    };
  });
}

/** The school queue, oldest first. The CPF is masked on the server (it never leaves whole), the e-mail too. */
export async function listPendingDependents(viewer: SessionIdentity, schoolId: string): Promise<PendingDependent[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{
      member_id: string; full_name: string; cpf_ciphertext: string; birth_date: string; email: string | null; relationship: DependentRelationship; relationship_note: string | null;
      holder_name: string; holder_kind: "student" | "employee"; slot_index: number; requested_at: string; own: boolean; today: string;
    }>(sql`
      select l.member_id, d.full_name, d.cpf_ciphertext, d.birth_date::text as birth_date, d.email::text as email, l.relationship::text as relationship, l.relationship_note,
             h.full_name as holder_name, h.kind::text as holder_kind, sl.slot_index::int as slot_index, l.requested_at::text as requested_at,
             (l.holder_member_id in (select app.my_household_member_ids()) or l.member_id in (select app.my_household_member_ids())) as own,
             (now() at time zone s.time_zone)::date::text as today
        from app.dependent_links l
        join app.members d on d.id = l.member_id and d.school_id = l.school_id
        join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id
        join app.dependent_slots sl on sl.id = l.slot_id
        join app.schools s on s.id = l.school_id
       where l.school_id = ${schoolId} and l.status = 'pending'
       order by l.requested_at, l.member_id`),
  );
  return rows.map((r) => {
    const adult = isAdultOn(r.birth_date, r.today);
    return {
      memberId: r.member_id, fullName: r.full_name, maskedCpf: maskedCpfOf(r.cpf_ciphertext), birthDate: r.birth_date, adult,
      maskedEmail: adult && r.email ? maskEmail(r.email) : null, relationship: r.relationship, relationshipNote: r.relationship_note,
      holderName: r.holder_name, holderKind: r.holder_kind, slotIndex: Number(r.slot_index), requestedAt: r.requested_at, ownHousehold: r.own,
    };
  });
}

/** An approved dependent as the staff sees them (CPF masked on the server), with the holder. */
export interface ApprovedDependent {
  memberId: string;
  fullName: string;
  maskedCpf: string;
  birthDate: string;
  relationship: DependentRelationship;
  relationshipNote: string | null;
  holderName: string;
  holderKind: "student" | "employee";
  slotIndex: number;
  /** D99: the viewer is the holder or the dependent, or the holder is in their own household. */
  ownHousehold: boolean;
}

/** The approved dependents of the school, by holder name (at most 200, as the viewer's session). */
export async function listApprovedDependents(viewer: SessionIdentity, schoolId: string): Promise<ApprovedDependent[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{
      member_id: string; full_name: string; cpf_ciphertext: string; birth_date: string; relationship: DependentRelationship; relationship_note: string | null;
      holder_name: string; holder_kind: "student" | "employee"; slot_index: number; own: boolean;
    }>(sql`
      select l.member_id, d.full_name, d.cpf_ciphertext, d.birth_date::text as birth_date, l.relationship::text as relationship, l.relationship_note,
             h.full_name as holder_name, h.kind::text as holder_kind, sl.slot_index::int as slot_index,
             (l.holder_member_id in (select app.my_household_member_ids()) or l.member_id in (select app.my_household_member_ids())) as own
        from app.dependent_links l
        join app.members d on d.id = l.member_id and d.school_id = l.school_id
        join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id
        join app.dependent_slots sl on sl.id = l.slot_id
       where l.school_id = ${schoolId} and l.status = 'approved'
       order by h.full_name, sl.slot_index
       limit 200`),
  );
  return rows.map((r) => ({
    memberId: r.member_id, fullName: r.full_name, maskedCpf: maskedCpfOf(r.cpf_ciphertext), birthDate: r.birth_date, relationship: r.relationship,
    relationshipNote: r.relationship_note, holderName: r.holder_name, holderKind: r.holder_kind, slotIndex: Number(r.slot_index), ownHousehold: r.own,
  }));
}

/** The super admin's read of the switch (RLS: only the platform sees every school's settings). */
export async function dependentsEnabledOf(viewer: SessionIdentity, schoolId: string): Promise<boolean> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ enabled: boolean }>(sql`select dependents_enabled as enabled from app.school_settings where school_id = ${schoolId}::uuid`),
  );
  return Boolean(rows[0]?.enabled);
}
