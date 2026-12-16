import { captureLoggedError, currentTraceId, sendLog } from "../observability/capture";
import { scrub, scrubDeep } from "./scrub";

type Level = "info" | "warn" | "error";

function describe(error: unknown): Record<string, unknown> | undefined {
  if (error === undefined) return undefined;
  if (error instanceof Error) return { name: error.name, message: scrub(error.message), code: (error as { code?: unknown }).code };
  return { value: scrub(String(error)) };
}

function write(level: Level, message: string, meta?: Record<string, unknown>, error?: unknown) {
  const trace = currentTraceId();
  const fields = { ...(meta ? { meta: scrubDeep(meta) } : {}), ...(error !== undefined ? { error: describe(error) } : {}) };
  const line = JSON.stringify({ level, time: new Date().toISOString(), message: scrub(message), ...(trace ? { trace } : {}), ...fields });
  if (level !== "info") sendLog(level, scrub(message), fields);
  if (level === "error") {
    console.error(line);
    captureLoggedError(scrub(message), meta ? (scrubDeep(meta) as Record<string, unknown>) : undefined, error);
  } else if (level === "warn") console.warn(line);
  else console.info(line);
}

/** The only logger: structured JSON, every string scrubbed of PII first (V13). */
export const log = {
  info: (message: string, meta?: Record<string, unknown>) => write("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>, error?: unknown) => write("warn", message, meta, error),
  error: (message: string, meta?: Record<string, unknown>, error?: unknown) => write("error", message, meta, error),
};
