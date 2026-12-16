import "server-only";
import { sql } from "drizzle-orm";
import { after } from "next/server";
import { deliverNotice } from "@/shared/infrastructure/email/resend-sender";
import { isDemoMode, serverEnv } from "@/shared/infrastructure/env";
import { sha256Hex } from "@/shared/infrastructure/crypto/timing-safe";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { log } from "@/shared/infrastructure/logger";
import { scrub, scrubDeep } from "@/shared/infrastructure/logger/scrub";
import { currentTraceId } from "@/shared/infrastructure/observability/capture";
import { metricCounter } from "@/shared/infrastructure/privileged-metrics";
import { runOutbox, type OutboxHandler } from "@/shared/infrastructure/privileged-outbox-worker";
import { alertFor } from "../application/alerts";
import type { SecurityEvent, SecurityEventSink } from "../application/ports";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: string | null | undefined) => (v && UUID.test(v) ? v : null);

/**
 * Delivers one `email.notice` row. A missing `RESEND_API_KEY` is also recorded as a warning event
 * (`email.not_configured`): the sink folds repeats of the same fingerprint, so it shows once an hour.
 */
export const deliverNoticeRow: OutboxHandler = async (payload, row) => {
  if (isDemoMode()) return { kind: "sent" }; // D121: the demo sends no mail; the row is settled
  const outcome = await deliverNotice(payload, row.id);
  if (outcome.kind === "failed" && outcome.code === "not_configured") {
    await dbSecurityEvents.record({ kind: "email.not_configured", severity: "warning", message: "RESEND_API_KEY não configurada: os avisos por e-mail não são enviados." });
  }
  return outcome;
};

/**
 * D118: right after an alert is queued, deliver it once the response is sent; the daily cron alone
 * would delay a critical alert by up to 24 h. Newest rows first, so an old backlog cannot starve it.
 * Outside a request (script, cron) `after` throws and the next scheduled run delivers instead.
 */
function kickAlertDelivery(): void {
  try {
    after(() =>
      runOutbox({ "email.notice": deliverNoticeRow }, { limit: 5, topics: ["email.notice"], newestFirst: true }).catch((error: unknown) => log.error("alert delivery kick failed", {}, error)),
    );
  } catch {
    // Not inside a request scope.
  }
}

/**
 * D118: queues the alert mail (outbox topic `email.notice`) for a critical event or a new server
 * error. One row per kind per hour: the dedupe key swallows the rest. Best effort, never throws.
 */
async function enqueueAlert(event: SecurityEvent, occurrences: number): Promise<void> {
  try {
    const notice = alertFor(event, occurrences, serverEnv().ALERT_EMAIL_TO, new Date());
    if (!notice) return;
    const queued = await withSystemTransaction({ actorAccountId: null, purpose: "security alert: enqueue" }, (tx) =>
      tx.execute<{ id: number }>(sql`insert into app.outbox (topic, payload, dedupe_key)
        values ('email.notice', ${JSON.stringify(notice.payload)}::text::jsonb, ${notice.dedupeKey})
        on conflict (dedupe_key) do nothing
        returning id`),
    );
    if (queued.length > 0) kickAlertDelivery();
  } catch (error) {
    log.error("security alert not queued", { kind: event.kind }, error);
  }
}

/**
 * Writes to `app.security_events` through `app_private.log_security_event`, which folds repeats of
 * the same fingerprint within an hour. Everything is scrubbed (V13). Logging must never break the
 * request that triggered it, so failures only go to the server log.
 */
export const dbSecurityEvents: SecurityEventSink = {
  async record(event: SecurityEvent): Promise<void> {
    // D174: the table folds repeats and keeps 90 days; the daily total keeps every one.
    metricCounter.count([{ metric: "seguranca.eventos", details: { tipo: event.kind, gravidade: event.severity ?? "info" } }]);
    const message = event.message ? scrub(event.message).slice(0, 500) : null;
    // Paths and user agents are attacker-controlled text too: a CPF or email typed into a URL must
    // not reach the table in clear (INPUT-2).
    const path = event.path ? scrub(event.path).slice(0, 300) : null;
    const userAgent = event.userAgent ? scrub(event.userAgent).slice(0, 500) : null;
    const fingerprint = sha256Hex([event.kind, event.ip ?? "", path ?? "", message ?? ""].join("|"));
    const trace = currentTraceId();
    const metadata = JSON.stringify(scrubDeep({ ...event.metadata, ...(trace ? { trace } : {}) }));
    const method = event.method && /^[A-Z]{3,7}$/.test(event.method) ? event.method : null;
    const status = event.statusCode && event.statusCode >= 100 && event.statusCode <= 599 ? event.statusCode : null;
    try {
      const occurrences = await withSystemTransaction({ actorAccountId: uuidOrNull(event.actorAccountId), requestIp: event.ip ?? undefined, purpose: "security event" }, async (tx) => {
        const [logged] = await tx.execute<{ id: string }>(sql`select app_private.log_security_event(
          ${event.kind}, ${event.severity ?? "info"}::app.security_severity, ${status}::smallint, ${fingerprint},
          ${uuidOrNull(event.actorAccountId)}::uuid, ${uuidOrNull(event.schoolId)}::uuid, ${uuidOrNull(event.partnerId)}::uuid,
          ${event.ip ?? null}::inet, ${userAgent}, ${method}, ${path},
          ${message}, ${event.digest?.slice(0, 64) ?? null}, ${metadata}::text::jsonb) as id`);
        if (!logged) return null;
        const [row] = await tx.execute<{ occurrences: number }>(sql`select occurrences from app.security_events where id = ${logged.id}::uuid`);
        return row?.occurrences ?? null;
      });
      if (occurrences !== null) {
        await enqueueAlert({ ...event, ...(path ? { path } : {}), ...(message ? { message } : {}) }, occurrences);
      }
    } catch (error) {
      log.error("security event not recorded", { kind: event.kind }, error);
    }
  },
};
