import { deliverOutbox } from "@/modules/identity";
import { purgePhotoFiles, runRetentionJob } from "@/modules/membership";
import { deliverPendingPush, queueAutomaticOfferPushes } from "@/modules/notifications";
import { runDailyMaintenance, trackJob, type JobName } from "@/modules/security";
import { collectDailyMetrics, sendMonthlyReportNotices, sendNetworkSummaries } from "@/modules/statistics";
import { notifyNetworkCapacity } from "@/modules/tenancy";
import { safeEqual } from "@/shared/infrastructure/crypto/timing-safe";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import { fail, ok } from "@/shared/kernel/result";

/** Runs every step even when one fails (each is its own transaction), then rethrows the first failure so the job is still recorded as failed. */
async function inSteps(steps: Record<string, () => Promise<unknown>>): Promise<Record<string, unknown>> {
  const done: Record<string, unknown> = {};
  let failure: unknown;
  for (const [name, run] of Object.entries(steps)) {
    try {
      done[name] = await run();
    } catch (error) {
      log.error("cron step failed", { step: name }, error);
      failure ??= error;
    }
  }
  if (failure !== undefined) throw failure;
  return done;
}

const JOBS: Record<JobName, () => Promise<unknown>> = {
  outbox: () => deliverOutbox(25),
  // D174: in this order, each in its own transaction, so a metrics failure never undoes the cleanup.
  // D181: the network capacity notices come last; no step hides or undoes another.
  maintenance: () => inSteps({ cleanup: runDailyMaintenance, metrics: collectDailyMetrics, networkCapacity: notifyNetworkCapacity }),
  photos: purgePhotoFiles,
  // D60: scheduled but OFF — answers "disabled" until RETENTION_CRON_ENABLED=on.
  retention: runRetentionJob,
  // D150: birthday (1st of the month) and win-back pushes, then whatever is still queued.
  push: async () => ({ queued: await queueAutomaticOfferPushes(), delivered: await deliverPendingPush(200) }),
  // D153: no-op except on day 1 (São Paulo); idempotent per month.
  // D181: the networks' summary goes out with it, in its own transaction.
  "monthly-report": () => inSteps({ report: sendMonthlyReportNotices, networks: sendNetworkSummaries }),
};

/**
 * Scheduled jobs (Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`). Fails closed: without a
 * configured secret nothing runs. The secret is compared in constant time.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/cron/[job]">) {
  const secret = serverEnv().CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(header, `Bearer ${secret}`)) {
    return Response.json(fail("UNAUTHENTICATED"), { status: 401 });
  }
  const { job } = await params;
  if (!Object.hasOwn(JOBS, job)) return Response.json(fail("NOT_FOUND"), { status: 404 });
  try {
    return Response.json(ok(await trackJob(job as JobName, JOBS[job as JobName])));
  } catch (error) {
    log.error("cron job failed", { job }, error);
    return Response.json(fail("INTERNAL"), { status: 500 });
  }
}
