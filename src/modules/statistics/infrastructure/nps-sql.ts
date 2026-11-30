import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { NpsRow } from "../application/ports";
import { MIN_NPS_ANSWERS, npsScore } from "../domain/nps";
import type { StatisticsScope } from "../domain/statistics";
import { inCurrent, n, scoped, type Win } from "./sql-window";

/**
 * D152: the NPS of each store in scope, from the answers given inside the window. Stores under MIN_NPS_ANSWERS
 * answers are left out by the query itself, so a count of 1 to 4 never reaches the app. Never who answered.
 */
export async function npsSql(tx: SqlExecutor, w: Win, scope: StatisticsScope | null): Promise<NpsRow[]> {
  const rows = await tx.execute<{ id: string; name: string; answers: number; promoters: number; detractors: number }>(sql`
    select p.id, p.trade_name as name, count(*)::int as answers,
           (count(*) filter (where r.score >= 9))::int as promoters, (count(*) filter (where r.score <= 6))::int as detractors
      from app.nps_responses r join app.partners p on p.id = r.partner_id
     where r.score is not null and ${inCurrent(sql`r.answered_at`, w)} and ${scoped(scope, sql`r.school_id`, sql`r.partner_id`)}
     group by p.id, p.trade_name
    having count(*) >= ${MIN_NPS_ANSWERS}
     order by answers desc, p.trade_name
     limit 20`);
  return rows.flatMap((r) => {
    const score = npsScore({ answers: n(r.answers), promoters: n(r.promoters), detractors: n(r.detractors) });
    return score === null ? [] : [{ id: r.id, name: r.name, answers: n(r.answers), score }];
  });
}

