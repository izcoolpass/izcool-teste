import * as Sentry from "@sentry/nextjs";

/** The id Sentry gives the current request: the same one on its errors and logs. Undefined without a DSN. */
export function currentTraceId(): string | undefined {
  try {
    return Sentry.getTraceData()["sentry-trace"]?.split("-")[0];
  } catch {
    return undefined;
  }
}

/** D173 — warnings and errors are kept in Sentry Logs for 30 days (Vercel keeps them for 1 hour). Arguments arrive scrubbed. */
export function sendLog(level: "warn" | "error", message: string, fields: Record<string, unknown>): void {
  try {
    if (Sentry.getClient()) Sentry.logger[level](message, fields);
  } catch {
    // Observability must never break the code path that is reporting.
  }
}

/**
 * `log.error` forwards here. `message` and `meta` arrive already scrubbed by the logger; the event
 * is scrubbed again in `beforeSend`. A no-op when Sentry has no client (no DSN).
 */
export function captureLoggedError(message: string, meta: Record<string, unknown> | undefined, error: unknown): void {
  try {
    if (!Sentry.getClient()) return;
    Sentry.captureException(error instanceof Error ? error : new Error(message), { extra: { message, ...(meta ? { meta } : {}) } });
  } catch {
    // Observability must never break the code path that is reporting an error.
  }
}
