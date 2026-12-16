import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { sentryOptions } from "@/shared/infrastructure/observability/sentry-options";

/**
 * Sentry init for the server runtimes. Without a DSN it is inert. The Node runtime reads the DSN
 * through `serverEnv()`; the edge runtime (no route uses it today) reads `process.env` directly
 * because the full env schema is not loaded there.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { serverEnv } = await import("@/shared/infrastructure/env");
    let dsn: string | undefined;
    let environment: string | undefined;
    try {
      const env = serverEnv();
      dsn = env.SENTRY_DSN;
      environment = env.APP_ENV;
    } catch {
      // An invalid environment fails loudly on the first request; Sentry just stays off.
    }
    Sentry.init(sentryOptions(dsn, environment));
  } else if (process.env.NEXT_RUNTIME === "edge") {
    Sentry.init(sentryOptions(process.env.SENTRY_DSN || undefined, process.env.APP_ENV));
  }
}

/**
 * Server errors → Sentry (scrubbed in `beforeSend`) and one scrubbed `security_events` row (kind
 * `app.error`) carrying the digest the user sees on the error page, so support can find it in
 * /admin/seguranca. The security row is Node runtime only.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  Sentry.captureRequestError(error, request, context);
  // Positive check with the import inside: the edge bundle drops it only then (it reaches node:crypto).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { securityEvents } = await import("@/modules/security");
    const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
    // D173: Sentry stores the error before Next.js gives it the code the person sees, so this line ties both to the request.
    const { log } = await import("@/shared/infrastructure/logger");
    log.warn("page error", { digest: digest ?? null, route: context.routePath });
    const name = error instanceof Error ? error.name : "Error";
    await securityEvents.record({
      kind: "app.error",
      severity: "warning",
      statusCode: 500,
      method: request.method,
      path: request.path.split("?")[0]!.slice(0, 300),
      message: `${name} em ${context.routeType} ${context.routePath}`,
      ...(digest ? { digest } : {}),
      metadata: { renderSource: context.renderSource ?? null },
    });
  }
};
