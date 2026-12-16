import { scrubSentryPayload } from "./scrub-event";

/** Sample rate for performance traces. Errors are always sent. */
export const TRACES_SAMPLE_RATE = 0.1;

/**
 * Options shared by the server, edge and browser `Sentry.init`. Inert without a DSN (`enabled` is
 * false). No Session Replay, no feedback widget, no default PII, and every payload is scrubbed.
 */
export function sentryOptions(dsn: string | undefined, environment: string | undefined) {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: environment ?? "unknown",
    sendDefaultPii: false,
    tracesSampleRate: TRACES_SAMPLE_RATE,
    beforeSend: scrubSentryPayload,
    beforeSendTransaction: scrubSentryPayload,
    beforeBreadcrumb: scrubSentryPayload,
    beforeSendLog: scrubSentryPayload,
  };
}
