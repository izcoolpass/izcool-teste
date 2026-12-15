import "server-only";
import { sql } from "drizzle-orm";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";

/**
 * D167 — which institutions of THIS store's parcerias have dependents on, for the boxes of the offer
 * form. A store's session cannot read an institution's settings; only this yes or no leaves here. The
 * caller passes the store of the active profile, never an id from input.
 */
export async function schoolsWithDependents(partnerId: string): Promise<ReadonlySet<string>> {
  const rows = await withSystemTransaction({ actorAccountId: null, purpose: "offers: institutions with dependents" }, (tx) =>
    tx.execute<{ school_id: string }>(sql`
      select st.school_id from app.school_settings st join app.partnerships ps on ps.school_id = st.school_id
       where ps.partner_id = ${partnerId}::uuid and st.dependents_enabled`),
  );
  return new Set([...rows].map((r) => r.school_id));
}
