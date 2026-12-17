// Domain
export { growth, HOUR_BANDS, ownScope, pauseDuration, pickScope, SCOPE_KINDS, WEEKDAYS, type ScopeKind, type StatisticsScope } from "./domain/statistics";
export { healthBand, healthScore, HEALTH_BAND_LABEL, type HealthBand, type HealthScore } from "./domain/health";
export { MIN_NPS_ANSWERS, npsScore } from "./domain/nps";
export { businessMetrics, type BusinessMetrics } from "./domain/business";
export { monthLabel, noticeMonth, reportMonthOptions, reportMonths, type ReportMonth } from "./domain/report-month";

export { pushRates, PUSH_SOURCE_LABEL, PUSH_SOURCES, rate, shapeSources, sumCounters, type PushData } from "./domain/push";

// Use cases (called by the pages and route handlers with `statisticsDeps()` / `reportDeps()` and the actors below)
export { adminStatistics, ownStatistics, parseStatisticsQuery } from "./application/statistics";
export { monthlyReport } from "./application/report";
export type { AdminStatistics, DependentsStatistics, HealthRow, HealthStatistics, MonthlyReport, NpsRow, OwnStatistics, OwnStatisticsActor, RankRow, ReportDeps, StatisticsActor, StatisticsDeps, StatisticsStore } from "./application/ports";

// Metrics (D174)
export { choicesOf } from "./domain/metric-visibility";
export { metricsOverview, roleVisibility, saveRoleVisibility } from "./application/metrics";
export { collectDailyMetrics, metricsStore } from "./infrastructure/privileged-metrics-store";
export { MetricsTable } from "./ui/metrics-table";
export { MetricVisibilityForm } from "./ui/metric-visibility-form";

// Infrastructure
export { ownStatisticsActor, reportDeps, sendMonthlyReportNotices, statisticsActor, statisticsDeps } from "./infrastructure/wiring";

export { sendNetworkSummaries } from "./infrastructure/privileged-network-summary";

export { adminPushStatistics, ownPushStatistics } from "./infrastructure/privileged-push-store";

// UI
export { ClientsBlock, PartnershipsBlock, RankingBlock, UsageBlock } from "./ui/statistics-blocks";
export { PausesBlock } from "./ui/pause-blocks";
export { DependentsBlock } from "./ui/dependents-block";
export { CardsBlock, CustomersBlock, OwnRankingBlock, RhythmBlock } from "./ui/own-blocks";
export { BusinessBlock } from "./ui/business-block";
export { HealthBlock } from "./ui/health-block";
export { NpsBlock } from "./ui/nps-block";
export { ReportForm } from "./ui/report-form";
export { PushBlock } from "./ui/push-block";

// Painel summaries (home of the store owner and of the school/company)
export { schoolPainelSummary, storePainelSummary, type SchoolPainelFacts, type SchoolPainelSummary, type SchoolQueueCounts, type StorePainelFacts, type StorePainelSummary } from "./application/painel-summary";
export { schoolPainel, storePainel } from "./infrastructure/painel-summary-queries";
export { SchoolPainelBlocks } from "./ui/painel-school";
export { StorePainelBlocks } from "./ui/painel-store";
