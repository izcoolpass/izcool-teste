import "server-only";
import { rateLimiter } from "@/modules/security";
import { queueMonthlyReportNotices, type ReportNoticeOutcome } from "../application/report";
import type { OwnStatisticsActor, ReportDeps, StatisticsActor, StatisticsDeps } from "../application/ports";
import { ownScope } from "../domain/statistics";
import { privilegedReportStore } from "./privileged-report-store";
import { privilegedStatisticsStore } from "./privileged-statistics-store";
import { renderReportPdf } from "./report-pdf";

export function statisticsDeps(): StatisticsDeps {
  return { store: privilegedStatisticsStore };
}

/** D153: the monthly PDF of the caller's own school or store. */
export function reportDeps(): ReportDeps {
  return { store: privilegedReportStore, limiter: rateLimiter, render: renderReportPdf, now: () => new Date() };
}

/** D153, for the cron route: on day 1 (São Paulo) queues the "report ready" notice and e-mail; any other day it does nothing. */
export function sendMonthlyReportNotices(): Promise<ReportNoticeOutcome> {
  return queueMonthlyReportNotices({ store: privilegedReportStore, now: () => new Date() });
}

/** The session's actor, structurally typed so this module never imports identity. */
export function statisticsActor(actor: { accountId: string; profile: { kind: string; role?: string } }): StatisticsActor {
  return { accountId: actor.accountId, isSuperAdmin: actor.profile.kind === "role" && actor.profile.role === "super_admin" };
}

/** A school or store profile reading its own numbers; the client comes from the verified profile. */
export function ownStatisticsActor(actor: { accountId: string; profile: { kind: string; role?: string; schoolId?: string | null; partnerId?: string | null } }): OwnStatisticsActor {
  return { accountId: actor.accountId, scope: ownScope(actor.profile) };
}
