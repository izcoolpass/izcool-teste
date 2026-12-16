import "server-only";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { log } from "@/shared/infrastructure/logger";
import { countMetricsSql } from "@/shared/infrastructure/metrics-sql";
import type { Actor } from "./guard";

const MOBILE = /Mobi|Android|iPhone|iPad/i;

/** The first visit of the day marks the account and counts one person (D174); the others change nothing. */
export async function recordVisitSql(tx: SqlExecutor, accountId: string, profile: { role?: string; schoolId?: string | null; partnerId?: string | null }, mobile: boolean): Promise<boolean> {
  const first = await tx.execute(sql`
    update app.accounts set last_seen_at = now()
     where id = ${accountId}::uuid and (last_seen_at is null or (last_seen_at at time zone 'America/Sao_Paulo')::date < (now() at time zone 'America/Sao_Paulo')::date) returning id`);
  if (first.length === 0) return false;
  await countMetricsSql(tx, [{
    metric: "acesso.pessoas", schoolId: profile.schoolId ?? null, partnerId: profile.partnerId ?? null,
    details: { perfil: profile.role ?? "membro", aparelho: mobile ? "celular" : "computador" },
  }]);
  return true;
}

/** Called by the area shell. Support mode (D157) is not a visit of the person. Never throws. */
export async function recordVisit(actor: Actor): Promise<void> {
  if (actor.impersonation) return;
  const mobile = MOBILE.test((await headers()).get("user-agent") ?? "");
  after(() =>
    withSystemTransaction({ actorAccountId: null, purpose: "visit of the day (D174)" }, (tx) => recordVisitSql(executorOf(tx), actor.accountId, actor.profile, mobile)).catch((error: unknown) => log.warn("visit not recorded", {}, error)),
  );
}
