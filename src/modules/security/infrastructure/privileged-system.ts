import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { log } from "@/shared/infrastructure/logger";
import { metricCounter } from "@/shared/infrastructure/privileged-metrics";
import { scrub } from "@/shared/infrastructure/logger/scrub";
import type { SystemReads } from "../application/system-status";
import type { JobName, JobRow } from "../domain/jobs";
import { jobRowsSql, recordJobRunSql, systemStatusSql } from "./system-sql";
import { dbSecurityEvents } from "./privileged-security-events";

/** The viewer is checked in `application/system-status.ts` before this runs. */
export const systemReads: SystemReads = {
  status: () => withSystemTransaction({ actorAccountId: null, purpose: "system status (D173)" }, (tx) => systemStatusSql(executorOf(tx))),
};

export function jobRows(): Promise<JobRow[]> {
  return withSystemTransaction({ actorAccountId: null, purpose: "job status (D173)" }, (tx) => jobRowsSql(executorOf(tx)));
}

/** Runs one daily job and records how it ended. A failure is a critical event, so it is e-mailed (D118), and is thrown again. */
export async function trackJob<T>(job: JobName, run: () => Promise<T>): Promise<T> {
  const record = (error: string | null) =>
    withSystemTransaction({ actorAccountId: null, purpose: "job status: record" }, (tx) => recordJobRunSql(executorOf(tx), job, error)).catch((e: unknown) => log.error("job run not recorded", { job }, e));
  const startedAt = Date.now();
  const measure = (outcome: "ok" | "falhou") => {
    const details = { tarefa: `${job}.${outcome}` };
    metricCounter.count([{ metric: "sistema.tarefas", details }, { metric: "sistema.tempo_tarefas", details, value: Date.now() - startedAt }]);
  };
  try {
    const result = await run();
    measure("ok");
    await record(null);
    return result;
  } catch (error) {
    measure("falhou");
    const reason = scrub(error instanceof Error ? error.message : String(error)).slice(0, 300);
    await record(reason);
    await dbSecurityEvents.record({ kind: "job.failed", severity: "critical", path: `/api/cron/${job}`, message: reason });
    throw error;
  }
}
