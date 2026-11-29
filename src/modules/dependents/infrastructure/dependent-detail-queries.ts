import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import { isAdultOn, type DependentRelationship, type DependentStatus } from "../domain/dependent";

/** Reads for the school's dependent detail and the holder's list, as the viewer's session (RLS) and filtered by school and ids. */

export interface DependentBond {
  holderId: string;
  holderName: string;
  holderKind: "student" | "employee";
  relationship: DependentRelationship;
  relationshipNote: string | null;
  status: DependentStatus;
  /** Approval instant ("dependente desde"), null while it was not approved. */
  approvedAt: string | null;
  slotType: "free" | "paid";
  slotIndex: number;
  /** Postgres timestamptz string; the CPF stays locked on the slot until then. Null before the first approval. */
  cpfLockedUntil: string | null;
  /** The lock is still in force right now. */
  cpfLocked: boolean;
  /** D99: the viewer is the holder or the dependent, or the holder is in their own household. */
  ownHousehold: boolean;
  /** The dependent card status (suspended with the holder, D18) and the holder's. */
  memberStatus: string;
  holderStatus: string;
  /** 18 or older on the school calendar day, and whether the card already has a login. */
  adult: boolean;
  hasLogin: boolean;
}

/** The link of one dependent of this school (null for another school's id or a member that is not a dependent). */
export async function dependentBond(viewer: SessionIdentity, schoolId: string, memberId: string): Promise<DependentBond | null> {
  const [r] = await withUserTransaction(viewer, (tx) =>
    tx.execute<{
      holder_id: string; holder_name: string; holder_kind: "student" | "employee"; relationship: DependentRelationship; relationship_note: string | null;
      status: DependentStatus; approved_at: string | null; slot_type: "free" | "paid"; slot_index: number; locked_until: string | null; locked: boolean; own: boolean;
      member_status: string; holder_status: string; birth_date: string; has_login: boolean; today: string;
    }>(sql`
      select h.id as holder_id, h.full_name as holder_name, h.kind::text as holder_kind, l.relationship::text as relationship, l.relationship_note,
             l.status::text as status, (case when l.status = 'approved' then l.decided_at end)::text as approved_at,
             sl.slot_type::text as slot_type, sl.slot_index::int as slot_index, sl.cpf_locked_until::text as locked_until, (sl.cpf_locked_until is not null and sl.cpf_locked_until > now()) as locked,
             (l.holder_member_id in (select app.my_household_member_ids()) or l.member_id in (select app.my_household_member_ids())) as own,
             d.status::text as member_status, h.status::text as holder_status, d.birth_date::text as birth_date, (d.account_id is not null) as has_login,
             (now() at time zone sc.time_zone)::date::text as today
        from app.dependent_links l
        join app.members d on d.id = l.member_id and d.school_id = l.school_id
        join app.schools sc on sc.id = l.school_id
        join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id
        join app.dependent_slots sl on sl.id = l.slot_id
       where l.member_id = ${memberId} and l.school_id = ${schoolId}`),
  );
  if (!r) return null;
  return {
    holderId: r.holder_id, holderName: r.holder_name, holderKind: r.holder_kind, relationship: r.relationship, relationshipNote: r.relationship_note,
    status: r.status, approvedAt: r.approved_at, slotType: r.slot_type === "paid" ? "paid" : "free", slotIndex: Number(r.slot_index),
    cpfLockedUntil: r.locked_until, cpfLocked: Boolean(r.locked), ownHousehold: r.own,
    memberStatus: r.member_status, holderStatus: r.holder_status, adult: isAdultOn(r.birth_date, r.today), hasLogin: r.has_login,
  };
}

export interface HolderDependent {
  memberId: string;
  fullName: string;
  relationship: DependentRelationship;
  relationshipNote: string | null;
  status: DependentStatus;
  /** Approval instant when approved, otherwise the request instant. */
  since: string;
}

export interface HolderDependents {
  enabled: boolean;
  items: HolderDependent[];
}

/** One holder's dependents (pending, approved and rejected; removed ones are history), at most 10, plus whether the school has the feature on. */
export async function listHolderDependents(viewer: SessionIdentity, schoolId: string, holderId: string): Promise<HolderDependents> {
  const [settings, rows] = await withUserTransaction(viewer, (tx) =>
    Promise.all([
      tx.execute<{ enabled: boolean }>(sql`select coalesce(dependents_enabled, false) as enabled from app.school_settings where school_id = ${schoolId}`),
      tx.execute<{ member_id: string; full_name: string; relationship: DependentRelationship; relationship_note: string | null; status: DependentStatus; since: string }>(sql`
        select d.id as member_id, d.full_name, l.relationship::text as relationship, l.relationship_note, l.status::text as status,
               coalesce(case when l.status = 'approved' then l.decided_at end, l.requested_at)::text as since
          from app.dependent_links l join app.members d on d.id = l.member_id and d.school_id = l.school_id
         where l.holder_member_id = ${holderId} and l.school_id = ${schoolId} and l.status in ('pending', 'approved', 'rejected')
         order by l.requested_at, d.id
         limit 10`),
    ]),
  );
  return {
    enabled: Boolean(settings[0]?.enabled),
    items: rows.map((r) => ({
      memberId: r.member_id, fullName: r.full_name, relationship: r.relationship, relationshipNote: r.relationship_note, status: r.status, since: r.since,
    })),
  };
}
