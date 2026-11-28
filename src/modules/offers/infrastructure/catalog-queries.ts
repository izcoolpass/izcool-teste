import "server-only";
import { sql } from "drizzle-orm";
import { likePattern } from "@/shared/infrastructure/db/like";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { CatalogBenefit, CatalogDetail, CatalogFilters, CatalogLocation } from "../application/read-models";
import { TERMS_COLUMNS, termsOf, type TermsRow } from "./benefit-queries";

/**
 * The member's catalog (US7.2), as the member's own session: RLS shows only active, approved offers
 * of ACTIVE parcerias with ACTIVE stores at a school where the viewer holds a card. The audience
 * follows the card the viewer is using: employees see "todos" and "funcionarios", students and
 * dependents see "todos" and "alunos".
 */

const partnerUrl = (path: string) => `/api/lojas/${path}`;

type CatalogRow = TermsRow & {
  id: string; title: string; time_zone: string; school_name: string; partner_id: string; trade_name: string; category_id: string; category: string; logo_path: string | null;
};

const audiences = (employee: boolean) => (employee ? ["todos", "funcionarios"] : ["todos", "alunos"]);

export type CatalogCard = { schoolId: string; employee: boolean };

/** D140 — each card brings its school and the audience that card sees. */
const ofCards = (cards: readonly CatalogCard[]) =>
  sql`(${sql.join(cards.map((c) => sql`(b.school_id = ${c.schoolId} and b.audience::text in (${sql.join(audiences(c.employee).map((a) => sql`${a}`), sql`, `)}))`), sql` or `)})`;

function toBenefit(r: CatalogRow): CatalogBenefit {
  return {
    ...termsOf(r), id: r.id, title: r.title, timeZone: r.time_zone, schoolName: r.school_name,
    partner: { id: r.partner_id, tradeName: r.trade_name, categoryId: r.category_id, category: r.category, logoUrl: r.logo_path ? partnerUrl(r.logo_path) : null },
  };
}

const COLUMNS = sql`b.id, b.title, s.time_zone, s.name as school_name, p.id as partner_id, p.trade_name, p.category_id, c.name as category, p.logo_path, ${TERMS_COLUMNS}`;
const FROM = sql`from app.benefits b join app.partners p on p.id = b.partner_id join app.partner_categories c on c.id = p.category_id join app.schools s on s.id = b.school_id`;
// The member's own catalog rule (active partnership, active store): staff or store-owner roles of the same account would otherwise widen RLS (D140).
const LIVE = sql`b.partnership_id in (select app.catalog_partnership_ids())`;

export async function catalogSql(exec: SqlExecutor, cards: readonly CatalogCard[], filters: CatalogFilters): Promise<CatalogBenefit[]> {
  if (cards.length === 0) return [];
  const q = filters.q === "" ? null : likePattern(filters.q);
  const rows = await exec.execute<CatalogRow>(sql`
      select ${COLUMNS} ${FROM}
       where ${ofCards(cards)} and ${LIVE} and b.status = 'active' and b.approval_status = 'approved'
         and (b.ends_at is null or b.ends_at > now())
         and (${filters.category}::text = '' or p.category_id = ${filters.category})
         and (${q}::text is null or b.title ilike ${q} escape '\\' or p.trade_name ilike ${q} escape '\\')
       order by (b.starts_at is not null and b.starts_at > now()), p.trade_name, b.title
       limit 200`);
  return rows.map(toBenefit);
}

export const catalog = (viewer: SessionIdentity, cards: readonly CatalogCard[], filters: CatalogFilters) =>
  withUserTransaction(viewer, (tx) => catalogSql(executorOf(tx), cards, filters));

type DetailRow = CatalogRow & {
  description: string | null; terms: string | null; partner_description: string | null; phone: string | null; whatsapp: string | null;
  instagram: string | null; website: string | null;
};

export async function catalogDetail(viewer: SessionIdentity, cards: readonly CatalogCard[], benefitId: string): Promise<CatalogDetail | null> {
  if (cards.length === 0) return null;
  const { row, locations } = await withUserTransaction(viewer, async (tx) => {
    const [row] = await tx.execute<DetailRow>(sql`
      select ${COLUMNS}, b.description, b.terms, p.description as partner_description, p.phone, p.whatsapp, p.instagram, p.website ${FROM}
       where b.id = ${benefitId} and ${ofCards(cards)} and ${LIVE} and b.status = 'active' and b.approval_status = 'approved'
         and (b.ends_at is null or b.ends_at > now())`);
    if (!row) return { row: null, locations: [] };
    const locations = await tx.execute<{ id: string; label: string; address: string; street_number: string | null; complement: string | null; neighborhood: string | null; city: string; state: string; is_primary: boolean; opening_hours: CatalogLocation["openingHours"] }>(sql`
      select id, label, address, street_number, complement, neighborhood, city, state, is_primary, opening_hours from app.partner_locations where partner_id = ${row.partner_id} order by is_primary desc, label`);
    return { row, locations };
  });
  if (!row) return null;
  return {
    ...toBenefit(row), description: row.description, terms: row.terms, partnerDescription: row.partner_description, phone: row.phone,
    whatsapp: row.whatsapp, instagram: row.instagram, website: row.website,
    locations: locations.map((l) => ({ id: l.id, label: l.label, address: l.address, streetNumber: l.street_number, complement: l.complement, neighborhood: l.neighborhood, city: l.city, state: l.state, isPrimary: l.is_primary, openingHours: l.opening_hours })),
  };
}
