import { deliverOutbox } from "@/modules/identity";
import { purgePhotoFiles, runRetentionJob } from "@/modules/membership";
import { deliverPendingPush, queueAutomaticOfferPushes } from "@/modules/notifications";
import { runDailyMaintenance, trackJob, type JobName } from "@/modules/security";
import { collectDailyMetrics, sendMonthlyReportNotices } from "@/modules/statistics";
import { safeEqual } from "@/shared/infrastructure/crypto/timing-safe";
import { serverEnv } from "@/shared/infrastructure/env";
import { log } from "@/shared/infrastructure/logger";
import { fail, ok } from "@/shared/kernel/result";

const JOBS: Record<JobName, () => Promise<unknown>> = {
  outbox: () => deliverOutbox(25),
  // D174: in this order, each in its own transaction, so a metrics failure never undoes the cleanup.
  maintenance: async () => ({ cleanup: await runDailyMaintenance(), metrics: await collectDailyMetrics() }),
  photos: purgePhotoFiles,
  // D60: scheduled but OFF — answers "disabled" until RETENTION_CRON_ENABLED=on.
  retention: runRetentionJob,
  // D150: birthday (1st of the month) and win-back pushes, then whatever is still queued.
  push: async () => ({ queued: await queueAutomaticOfferPushes(), delivered: await deliverPendingPush(200) }),
  // D153: no-op except on day 1 (São Paulo); idempotent per month.
  "monthly-report": sendMonthlyReportNotices,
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
