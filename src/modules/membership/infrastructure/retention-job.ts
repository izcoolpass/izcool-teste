import "server-only";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import { runRetention, SYSTEM, type RetentionReport } from "../application/erasure";
import { erasureDeps } from "./wiring";

export type RetentionJobResult = { enabled: false; message: string } | ({ enabled: true } & RetentionReport);

/**
 * The `retention` cron job (D60). Written, scheduled in vercel.json and OFF: unless
 * RETENTION_CRON_ENABLED=on it answers that it is disabled and touches nothing. Turning it on is
 * configuration only.
 */
export async function runRetentionJob(): Promise<RetentionJobResult> {
  if (serverEnv().RETENTION_CRON_ENABLED !== "on") {
    return { enabled: false, message: "Expurgo automático desligado (RETENTION_CRON_ENABLED=off). O apagamento é feito em /admin/seguranca/retencao." };
  }
  const result = await runRetention(erasureDeps(), SYSTEM);
  if (!result.success) throw new Error(`retention run refused: ${result.error.code}`);
  if (result.data.filesPending > 0) log.warn("retention left photo files in the bucket", { files: result.data.filesPending });
  if (result.data.accountsPending > 0) log.warn("retention left login accounts in Auth", { accounts: result.data.accountsPending });
  return { enabled: true, ...result.data };
}
