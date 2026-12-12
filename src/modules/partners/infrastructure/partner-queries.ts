import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import { executorOf } from "@/shared/infrastructure/db/executor";
import type { CategoryOption, CounterDeviceView, CounterLinkView, LocationView, PartnerProfileView, SchoolPartnershipView, StaffView, StorePartnershipNotice, StorePartnershipView, StoreStatusName } from "../application/read-models";
import type { PartnershipStatusName } from "../application/ports";
import type { OpeningHours } from "../domain/location";
import { partnerLogoUrl } from "../domain/profile";
import { activeLinkSql, storeDevicesSql } from "./counter-link-sql";

/** Read models for the store and school screens. Every query runs as the viewer's session (RLS decides what is visible). */

export async function partnerProfile(viewer: SessionIdentity, partnerId: string): Promise<PartnerProfileView | null> {
  const [row] = await withUserTransaction(viewer, (tx) =>
    tx.execute<Record<string, string | null>>(sql`
      select id, trade_name, legal_name, cnpj, category_id, description, phone, whatsapp, instagram, website,
             avg_ticket::text as avg_ticket, logo_path, status::text as status
        from app.partners where id = ${partnerId}`),
  );
  if (!row) return null;
  return {
    id: String(row.id), tradeName: String(row.trade_name), legalName: row.legal_name ?? null, cnpj: row.cnpj ?? null,
    categoryId: String(row.category_id), description: row.description ?? null, phone: row.phone ?? null, whatsapp: row.whatsapp ?? null,
    instagram: row.instagram ?? null, website: row.website ?? null, avgTicket: row.avg_ticket ?? null,
    logoUrl: row.logo_path ? partnerLogoUrl(row.logo_path) : null, status: row.status as StoreStatusName,
  };
}

export async function partnerCategories(viewer: SessionIdentity): Promise<CategoryOption[]> {
  const rows = await withUserTransaction(viewer, (tx) => tx.execute<{ id: string; name: string }>(sql`select id, name from app.partner_categories order by sort_order, name`));
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export async function partnerLocations(viewer: SessionIdentity, partnerId: string): Promise<LocationView[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; label: string; address: string; street_number: string | null; complement: string | null; neighborhood: string | null; city: string; state: string; postal_code: string | null; opening_hours: OpeningHours; is_primary: boolean }>(sql`
      select id, label, address, street_number, complement, neighborhood, city, state, postal_code, opening_hours, is_primary
        from app.partner_locations where partner_id = ${partnerId} order by is_primary desc, label`),
  );
  return rows.map((r) => ({ id: r.id, label: r.label, address: r.address, streetNumber: r.street_number, complement: r.complement, neighborhood: r.neighborhood, city: r.city, state: r.state, postalCode: r.postal_code, openingHours: r.opening_hours, isPrimary: r.is_primary }));
}

export async function partnerStaff(viewer: SessionIdentity, partnerId: string): Promise<StaffView[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; display_name: string; location_id: string | null; label: string | null; status: "active" | "suspended"; last_used_at: string | null }>(sql`
      select s.id, s.display_name::text as display_name, s.location_id, l.label, s.status::text as status, s.last_used_at::text as last_used_at
        from app.partner_staff s left join app.partner_locations l on l.id = s.location_id
       where s.partner_id = ${partnerId} order by (s.status = 'active') desc, s.display_name`),
  );
  return rows.map((r) => ({ id: r.id, displayName: r.display_name, locationId: r.location_id, locationLabel: r.label, status: r.status, lastUsedAt: r.last_used_at }));
}

/** D139/D159 — the store's active counter link and its released devices, as the owner's session. */
export async function counterLink(viewer: SessionIdentity, partnerId: string): Promise<{ link: CounterLinkView | null; devices: CounterDeviceView[] }> {
  return withUserTransaction(viewer, async (tx) => {
    const exec = executorOf(tx);
    return { link: await activeLinkSql(exec, partnerId), devices: await storeDevicesSql(exec, partnerId) };
  });
}

/** The store's parcerias, pending ones first (they wait for its answer). */
export async function storePartnerships(viewer: SessionIdentity, partnerId: string): Promise<StorePartnershipView[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; school_name: string; client_kind: StorePartnershipView["clientKind"]; status: PartnershipStatusName; started_at: string | null; status_reason: string | null; status_changed_at: string }>(sql`
      select ps.id, s.name as school_name, s.kind::text as client_kind, ps.status::text as status, ps.started_at::text as started_at,
             ps.status_reason, to_char(ps.status_changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as status_changed_at
        from app.partnerships ps join app.schools s on s.id = ps.school_id
       where ps.partner_id = ${partnerId}
       order by (ps.status = 'pending') desc, (ps.status = 'ended'), s.name`),
  );
  return rows.map((r) => ({ id: r.id, schoolName: r.school_name, clientKind: r.client_kind, status: r.status, startedAt: r.started_at, statusReason: r.status_reason, statusChangedAt: r.status_changed_at }));
}

/** How long an ended parceria stays on the store's Painel. */
export const ENDED_NOTICE_DAYS = 30;

/** D142 — the store's paused parcerias and those ended in the last ENDED_NOTICE_DAYS, newest change first (owner session, RLS). */
export async function storePartnershipNotices(viewer: SessionIdentity, partnerId: string): Promise<StorePartnershipNotice[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; school_name: string; client_kind: StorePartnershipNotice["clientKind"]; status: StorePartnershipNotice["status"]; since: string; reason: string | null; changed_by: StorePartnershipNotice["by"] }>(sql`
      select ps.id, s.name as school_name, s.kind::text as client_kind, ps.status::text as status,
             to_char(ps.status_changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as since, ps.status_reason as reason, ps.status_changed_by as changed_by
        from app.partnerships ps join app.schools s on s.id = ps.school_id
       where ps.partner_id = ${partnerId}
         and (ps.status = 'paused' or (ps.status = 'ended' and ps.status_changed_at > now() - make_interval(days => ${ENDED_NOTICE_DAYS})))
       order by ps.status_changed_at desc, s.name`),
  );
  return rows.map((r) => ({ id: r.id, schoolName: r.school_name, clientKind: r.client_kind, status: r.status, since: r.since, reason: r.reason, by: r.changed_by }));
}

/** The school's parcerias with the store, its category and how many benefícios are on offer. */
export async function schoolPartnerships(viewer: SessionIdentity, schoolId: string): Promise<SchoolPartnershipView[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; partner_id: string; trade_name: string; category: string; logo_path: string | null; status: PartnershipStatusName; store_status: StoreStatusName; started_at: string | null; active_benefits: number; status_reason: string | null; status_changed_at: string }>(sql`
      select ps.id, p.id as partner_id, p.trade_name, c.name as category, p.logo_path, ps.status::text as status,
             p.status::text as store_status, ps.started_at::text as started_at, ps.status_reason, to_char(ps.status_changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as status_changed_at,
             (select count(*)::int from app.benefits b where b.partnership_id = ps.id and b.status = 'active' and b.approval_status = 'approved'
                 and (b.ends_at is null or b.ends_at > now())) as active_benefits
        from app.partnerships ps join app.partners p on p.id = ps.partner_id join app.partner_categories c on c.id = p.category_id
       where ps.school_id = ${schoolId}
       order by (ps.status = 'ended'), (ps.status = 'pending') desc, p.trade_name`),
  );
  return rows.map((r) => ({
    id: r.id, partnerId: r.partner_id, tradeName: r.trade_name, category: r.category, logoUrl: r.logo_path ? partnerLogoUrl(r.logo_path) : null,
    status: r.status, storeStatus: r.store_status, startedAt: r.started_at, activeBenefits: r.active_benefits,
    statusReason: r.status_reason, statusChangedAt: r.status_changed_at,
  }));
}
