import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { PartnerStatusStore } from "../application/admin-status";
import { PARTNER_STATUSES, type PartnerStatus } from "../domain/partner-status";

export const listPartnersQuery = z.object({
  q: z.string().trim().max(80).default(""),
  status: z.union([z.enum(PARTNER_STATUSES), z.literal("")]).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ListPartnersQuery = z.output<typeof listPartnersQuery>;

export const PARTNERS_PAGE_SIZE = 20;

export interface PartnerRow {
  id: string;
  tradeName: string;
  category: string;
  status: PartnerStatus;
  schools: number;
  redemptions30d: number;
}

export interface PartnerPage {
  rows: PartnerRow[];
  total: number;
  counts: { active: number; paused: number; blocked: number; pending: number };
}

const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Directory of stores for the super admin (RLS: `visible_partner_ids` = all for a super admin). */
export async function listPartners(viewer: SessionIdentity, query: ListPartnersQuery): Promise<PartnerPage> {
  return withUserTransaction(viewer, async (tx) => {
    const pattern = likePattern(query.q);
    const [rows, [c]] = await Promise.all([
      tx.execute<{ id: string; trade_name: string; category: string; status: PartnerStatus; schools: number; redemptions: number; total: number }>(sql`
      select p.id, p.trade_name, c.name as category, p.status,
             (select count(*)::int from app.partnerships ps where ps.partner_id = p.id and ps.status = 'active') as schools,
             (select count(*)::int from app.redemptions r where r.partner_id = p.id and r.status = 'approved' and r.created_at > now() - interval '30 days') as redemptions,
             count(*) over ()::int as total
        from app.partners p join app.partner_categories c on c.id = p.category_id
       where (${query.q} = '' or p.trade_name ilike ${pattern} or p.legal_name ilike ${pattern})
         and (${query.status} = '' or p.status::text = ${query.status})
       order by p.trade_name
       limit ${PARTNERS_PAGE_SIZE} offset ${(query.page - 1) * PARTNERS_PAGE_SIZE}`),
      tx.execute<Record<string, unknown>>(sql`
      select count(*) filter (where status = 'active') as active, count(*) filter (where status = 'paused') as paused,
             count(*) filter (where status = 'blocked') as blocked, count(*) filter (where status = 'pending') as pending
        from app.partners`),
    ]);
    return {
      rows: rows.map((r) => ({ id: r.id, tradeName: r.trade_name, category: r.category, status: r.status, schools: Number(r.schools), redemptions30d: Number(r.redemptions) })),
      total: Number(rows[0]?.total ?? 0),
      counts: { active: Number(c?.active ?? 0), paused: Number(c?.paused ?? 0), blocked: Number(c?.blocked ?? 0), pending: Number(c?.pending ?? 0) },
    };
  });
}

export function partnerStatusStore(viewer: SessionIdentity): PartnerStatusStore {
  return {
    async currentStatus(partnerId) {
      const [row] = await withUserTransaction(viewer, (tx) => tx.execute<{ status: PartnerStatus }>(sql`select status from app.partners where id = ${partnerId}`));
      return row?.status ?? null;
    },
    async setStatus(partnerId, status, reason) {
      try {
        await withUserTransaction(viewer, (tx) => tx.execute(sql`select app.set_partner_status(${partnerId}::uuid, ${status}::app.partner_status, ${reason})`));
        return "ok";
      } catch (error) {
        // Drizzle wraps the driver error; the Postgres one is the cause.
        const e = ((error as { cause?: unknown })?.cause ?? error) as { hint?: string };
        if (e.hint === "owner_required") return "owner_required";
        throw error;
      }
    },
  };
}
