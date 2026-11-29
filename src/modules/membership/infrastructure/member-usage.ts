import "server-only";
import { sql } from "drizzle-orm";
import { decimalStringToCents } from "@/shared/domain/money";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { MemberUsage } from "../domain/usage";

/**
 * Uses, savings and the last use of ONE member of the viewer's school: a single aggregate (same rules as the
 * member's own history total, D105) on the viewer's session, so RLS applies, and filtered by school and member.
 */
export async function memberUsage(viewer: SessionIdentity, schoolId: string, memberId: string): Promise<MemberUsage> {
  const [r] = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ uses: number; saved: string; last_use: string | null }>(sql`
      select (count(*) filter (where status = 'approved'))::int as uses,
             coalesce(sum(saved_amount) filter (where status = 'approved'), 0)::text as saved,
             to_char(max(created_at) filter (where status = 'approved') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_use
        from app.redemptions
       where member_id = ${memberId} and school_id = ${schoolId} and status in ('approved', 'cancelled')`),
  );
  return { uses: Number(r?.uses ?? 0), savedCents: decimalStringToCents(r?.saved ?? "0"), lastUseAt: r?.last_use ?? null };
}
