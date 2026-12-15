import { kindLabel } from "../domain/labels";
import type { SecurityEvent } from "./ports";

/** What goes into `app.outbox`: topic `email.notice`, one row per kind per UTC hour. */
export interface AlertNotice {
  payload: {
    kind: "alert";
    to: string[];
    data: { kind: string; label: string; severity: string; path: string; message: string; digest: string };
  };
  dedupeKey: string;
}

/** `YYYYMMDDHH` in UTC: the throttling bucket (at most one alert per kind per hour). */
export function alertHour(now: Date): string {
  return now.toISOString().slice(0, 13).replace(/[-T]/g, "");
}

/**
 * D118: an alert mail goes out for a critical event, or for an `app.error` that has just appeared
 * (`occurrences === 1`: its fingerprint is new, repeats only bump the counter). No recipient (an empty list), no alert.
 * Pure: the caller enqueues the notice with `on conflict (dedupe_key) do nothing`.
 */
export function alertFor(event: SecurityEvent, occurrences: number, to: readonly string[] | undefined, now: Date): AlertNotice | null {
  if (!to || to.length === 0) return null;
  const isNewError = event.kind === "app.error" && occurrences === 1;
  const isReport = event.kind === "user.error_report"; // D164: a person sent the error to support
  if (event.severity !== "critical" && !isNewError && !isReport) return null;
  return {
    payload: {
      kind: "alert",
      to: [...to],
      data: {
        kind: event.kind,
        label: kindLabel(event.kind),
        severity: event.severity ?? "info",
        path: event.path ?? "",
        message: event.message ?? "",
        digest: event.digest ?? "",
      },
    },
    dedupeKey: `alert:${event.kind}:${alertHour(now)}`.slice(0, 200),
  };
}
