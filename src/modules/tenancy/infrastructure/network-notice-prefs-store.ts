import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { NetworkNoticePrefsStore } from "../application/network-notice-prefs";
import { ALL_NOTICES_ON, type NetworkNoticePrefs } from "../domain/network-notice-prefs";

/** D181 - the signed-in account's switches for one network; no row means everything on. Runs as the session: RLS decides. */
export async function networkNoticePrefs(viewer: { accountId: string }, networkId: string): Promise<NetworkNoticePrefs> {
  return withUserTransaction(viewer, async (tx) => {
    const [row] = await tx.execute<{ unit_status: boolean; capacity: boolean; monthly_summary: boolean }>(sql`
      select unit_status, capacity, monthly_summary from app.network_notice_prefs where network_id = ${networkId}::uuid and account_id = ${viewer.accountId}::uuid`);
    return row ? { unitStatus: row.unit_status, capacity: row.capacity, monthlySummary: row.monthly_summary } : ALL_NOTICES_ON;
  });
}

const isRlsRefusal = (error: unknown): boolean => ((error as { cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code) === "42501";

export const networkNoticePrefsStore: NetworkNoticePrefsStore = {
  async save(actor, networkId, prefs) {
    try {
      await withUserTransaction(actor, (tx) =>
        tx.execute(sql`
          insert into app.network_notice_prefs (account_id, network_id, unit_status, capacity, monthly_summary)
          values (${actor.accountId}::uuid, ${networkId}::uuid, ${prefs.unitStatus}, ${prefs.capacity}, ${prefs.monthlySummary})
          on conflict (account_id, network_id) do update
            set unit_status = excluded.unit_status, capacity = excluded.capacity, monthly_summary = excluded.monthly_summary, updated_at = now()`),
      );
      return "ok";
    } catch (error) {
      if (isRlsRefusal(error)) return "forbidden";
      throw error;
    }
  },
};
