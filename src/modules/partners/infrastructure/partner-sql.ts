import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { LocationInput } from "../domain/location";
import type { PartnerProfileInput } from "../domain/profile";
import type { PartnershipChange, PartnershipStatusName, StoredPin } from "../application/ports";

/**
 * Store-side writes inside the caller's transaction, as the OWNER's own session: RLS lets only the
 * owner update the store, its addresses and attendants; column grants and guard triggers keep the
 * rest (status, approval, counters) out of reach. Every change is audited without the PIN.
 */

const audit = (tx: SqlExecutor, action: string, entity: string, entityId: string, partnerId: string, schoolId: string | null, before: object | null, after: object | null) =>
  tx.execute(sql`select app.write_audit(${action}, ${entity}, ${entityId}::uuid, ${schoolId}::uuid, ${partnerId}::uuid,
    ${before === null ? null : JSON.stringify(before)}::text::jsonb, ${after === null ? null : JSON.stringify(after)}::text::jsonb, null)`);

// ---------------------------------------------------------------------------------------------
// Profile and logo
// ---------------------------------------------------------------------------------------------

type ProfileRow = { logo_path: string | null; cnpj: string | null; trade_name: string; avg_ticket: string | null };

export async function updateProfileSql(tx: SqlExecutor, partnerId: string, input: PartnerProfileInput): Promise<"ok" | "not_found"> {
  const [before] = await tx.execute<ProfileRow>(sql`select logo_path, cnpj, trade_name, avg_ticket::text as avg_ticket from app.partners where id = ${partnerId} for update`);
  if (!before) return "not_found";
  // The CNPJ is set once: an existing one is kept whatever the form says (the DB trigger also refuses a change).
  const updated = await tx.execute(sql`
    update app.partners
       set trade_name = ${input.tradeName}, legal_name = ${input.legalName}, cnpj = coalesce(cnpj, ${input.cnpj}),
           category_id = ${input.categoryId}, description = ${input.description}, phone = ${input.phone}, whatsapp = ${input.whatsapp},
           instagram = ${input.instagram}, website = ${input.website}, avg_ticket = ${input.avgTicket}::numeric
     where id = ${partnerId}
    returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.profile", "partner", partnerId, partnerId, null,
    { trade_name: before.trade_name, avg_ticket: before.avg_ticket }, { trade_name: input.tradeName, avg_ticket: input.avgTicket });
  return "ok";
}

export async function setLogoSql(tx: SqlExecutor, partnerId: string, path: string | null): Promise<{ previous: string | null } | "not_found"> {
  const [before] = await tx.execute<ProfileRow>(sql`select logo_path, cnpj, trade_name, avg_ticket::text as avg_ticket from app.partners where id = ${partnerId} for update`);
  if (!before) return "not_found";
  const updated = await tx.execute(sql`update app.partners set logo_path = ${path} where id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.logo", "partner", partnerId, partnerId, null, { logo_path: before.logo_path }, { logo_path: path });
  return { previous: before.logo_path };
}

/** RLS decides who may read the store: its owner, the super admin, staff and members of partnered schools. */
export async function isCurrentLogoSql(tx: SqlExecutor, partnerId: string, path: string): Promise<boolean> {
  const rows = await tx.execute(sql`select 1 from app.partners where id = ${partnerId} and logo_path = ${path}`);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------------------------

export async function createLocationSql(tx: SqlExecutor, partnerId: string, input: LocationInput): Promise<{ id: string }> {
  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.partner_locations (partner_id, label, address, street_number, complement, neighborhood, city, state, postal_code, opening_hours, is_primary)
    values (${partnerId}, ${input.label}, ${input.address}, ${input.streetNumber}, ${input.complement}, ${input.neighborhood}, ${input.city}, ${input.state}, ${input.postalCode},
            ${JSON.stringify(input.hours)}::text::jsonb, ${input.isPrimary})
    returning id`);
  if (!row) throw new Error("location insert returned no row");
  await audit(tx, "partner.location_create", "partner_location", row.id, partnerId, null, null, { label: input.label, city: input.city, state: input.state });
  return row;
}

export async function updateLocationSql(tx: SqlExecutor, partnerId: string, locationId: string, input: LocationInput): Promise<"ok" | "not_found"> {
  // Never demote the primary through the form: promoting another one is the only way (the trigger demotes the old).
  const updated = await tx.execute(sql`
    update app.partner_locations
       set label = ${input.label}, address = ${input.address}, street_number = ${input.streetNumber}, complement = ${input.complement}, neighborhood = ${input.neighborhood},
           city = ${input.city}, state = ${input.state}, postal_code = ${input.postalCode},
           opening_hours = ${JSON.stringify(input.hours)}::text::jsonb, is_primary = (is_primary or ${input.isPrimary})
     where id = ${locationId} and partner_id = ${partnerId}
    returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.location_update", "partner_location", locationId, partnerId, null, null, { label: input.label, city: input.city, state: input.state });
  return "ok";
}

export async function removeLocationSql(tx: SqlExecutor, partnerId: string, locationId: string): Promise<"ok" | "not_found" | "primary"> {
  const [row] = await tx.execute<{ is_primary: boolean; others: number }>(sql`
    select l.is_primary, (select count(*)::int from app.partner_locations o where o.partner_id = l.partner_id and o.id <> l.id) as others
      from app.partner_locations l where l.id = ${locationId} and l.partner_id = ${partnerId} for update`);
  if (!row) return "not_found";
  if (row.is_primary && row.others > 0) return "primary";
  await tx.execute(sql`delete from app.partner_locations where id = ${locationId} and partner_id = ${partnerId}`);
  await audit(tx, "partner.location_delete", "partner_location", locationId, partnerId, null, null, null);
  return "ok";
}

// ---------------------------------------------------------------------------------------------
// Attendants
// ---------------------------------------------------------------------------------------------

async function locationBelongs(tx: SqlExecutor, partnerId: string, locationId: string | null): Promise<boolean> {
  if (locationId === null) return true;
  const rows = await tx.execute(sql`select 1 from app.partner_locations where id = ${locationId} and partner_id = ${partnerId}`);
  return rows.length > 0;
}

export async function createStaffSql(tx: SqlExecutor, partnerId: string, input: { displayName: string; locationId: string | null } & StoredPin): Promise<{ id: string } | "location_not_found"> {
  if (!(await locationBelongs(tx, partnerId, input.locationId))) return "location_not_found";
  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.partner_staff (partner_id, location_id, display_name, pin_digest, pin_ciphertext)
    values (${partnerId}, ${input.locationId}, ${input.displayName}, ${input.pinDigest}, ${input.pinSealed})
    returning id`);
  if (!row) throw new Error("staff insert returned no row");
  await audit(tx, "partner.staff_create", "partner_staff", row.id, partnerId, null, null, { display_name: input.displayName });
  return row;
}

export async function updateStaffSql(tx: SqlExecutor, partnerId: string, staffId: string, input: { displayName: string; locationId: string | null }): Promise<"ok" | "not_found" | "location_not_found"> {
  if (!(await locationBelongs(tx, partnerId, input.locationId))) return "location_not_found";
  const updated = await tx.execute(sql`
    update app.partner_staff set display_name = ${input.displayName}, location_id = ${input.locationId}
     where id = ${staffId} and partner_id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.staff_update", "partner_staff", staffId, partnerId, null, null, { display_name: input.displayName });
  return "ok";
}

/** The PIN, its digest and its sealed copy never reach the audit: only the fact that it changed. */
export async function setStaffPinSql(tx: SqlExecutor, partnerId: string, staffId: string, pin: StoredPin): Promise<"ok" | "not_found"> {
  const updated = await tx.execute(sql`update app.partner_staff set pin_digest = ${pin.pinDigest}, pin_ciphertext = ${pin.pinSealed} where id = ${staffId} and partner_id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.staff_pin", "partner_staff", staffId, partnerId, null, null, null);
  return "ok";
}

/** D169 — `app.reveal_staff_pin` checks the owner and records the view in the same transaction. */
export async function revealStaffPinSql(tx: SqlExecutor, partnerId: string, staffId: string): Promise<{ sealed: string | null } | "not_found"> {
  const [row] = await tx.execute<{ pin_ciphertext: string | null }>(sql`select pin_ciphertext from app.reveal_staff_pin(${partnerId}::uuid, ${staffId}::uuid)`);
  return row ? { sealed: row.pin_ciphertext } : "not_found";
}

export async function setStaffStatusSql(tx: SqlExecutor, partnerId: string, staffId: string, status: "active" | "suspended"): Promise<"ok" | "not_found"> {
  const updated = await tx.execute(sql`update app.partner_staff set status = ${status}::app.staff_status where id = ${staffId} and partner_id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "partner.staff_status", "partner_staff", staffId, partnerId, null, null, { status });
  return "ok";
}

// ---------------------------------------------------------------------------------------------
// Parcerias
// ---------------------------------------------------------------------------------------------

/**
 * Locks the parceria the actor can see (RLS), asks `decide` for the target and updates it. The DB
 * guard re-checks the transition for this actor (a refusal surfaces as 42501 `partnership_transition`).
 */
export async function changePartnershipSql(
  tx: SqlExecutor,
  partnershipId: string,
  side: "school" | "partner",
  decide: (current: PartnershipStatusName) => PartnershipStatusName | null,
  reason: string | null = null,
): Promise<PartnershipChange | "not_found" | "refused"> {
  const [row] = await tx.execute<{ status: PartnershipStatusName; school_id: string; partner_id: string }>(sql`
    select status::text as status, school_id, partner_id from app.partnerships where id = ${partnershipId} for update`);
  if (!row) return "not_found";
  const target = decide(row.status);
  if (!target) return "refused";
  // The guard keeps the reason only on a pause or an end; the notice to the other side is a trigger in this transaction.
  const updated = await tx.execute(sql`update app.partnerships set status = ${target}::app.partnership_status, status_reason = ${reason} where id = ${partnershipId} returning id`);
  if (updated.length === 0) return "refused";
  // The audit scope guard lets a session name only schools it can read: the store names itself and carries the school in the payload.
  await audit(tx, "partnership.status", "partnership", partnershipId, row.partner_id, side === "school" ? row.school_id : null,
    { status: row.status }, { status: target, school_id: row.school_id, by: side, reason });
  return { from: row.status, to: target };
}
