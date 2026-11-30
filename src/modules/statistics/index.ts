// Domain
export { growth, HOUR_BANDS, ownScope, pauseDuration, pickScope, SCOPE_KINDS, WEEKDAYS, type ScopeKind, type StatisticsScope } from "./domain/statistics";
export { healthBand, healthScore, HEALTH_BAND_LABEL, type HealthBand, type HealthScore } from "./domain/health";
export { MIN_NPS_ANSWERS, npsScore } from "./domain/nps";
export { businessMetrics, type BusinessMetrics } from "./domain/business";
export { monthLabel, noticeMonth, reportMonthOptions, reportMonths, type ReportMonth } from "./domain/report-month";

// Use cases (called by the pages and route handlers with `statisticsDeps()` / `reportDeps()` and the actors below)
export { adminStatistics, ownStatistics, parseStatisticsQuery } from "./application/statistics";
export { monthlyReport } from "./application/report";
export type { AdminStatistics, DependentsStatistics, HealthRow, HealthStatistics, MonthlyReport, NpsRow, OwnStatistics, OwnStatisticsActor, RankRow, ReportDeps, StatisticsActor, StatisticsDeps, StatisticsStore } from "./application/ports";

// Infrastructure
export { ownStatisticsActor, reportDeps, sendMonthlyReportNotices, statisticsActor, statisticsDeps } from "./infrastructure/wiring";

// UI
export { ClientsBlock, PartnershipsBlock, RankingBlock, UsageBlock } from "./ui/statistics-blocks";
export { PausesBlock } from "./ui/pause-blocks";
export { DependentsBlock } from "./ui/dependents-block";
export { CardsBlock, CustomersBlock, OwnRankingBlock, RhythmBlock } from "./ui/own-blocks";
export { BusinessBlock } from "./ui/business-block";
export { HealthBlock } from "./ui/health-block";
export { NpsBlock } from "./ui/nps-block";
export { ReportForm } from "./ui/report-form";
