// Domain
export { growth, pauseDuration, pickScope, SCOPE_KINDS, type ScopeKind, type StatisticsScope } from "./domain/statistics";

// Use cases (called by the admin page with `statisticsDeps()` / `statisticsActor()`)
export { adminStatistics, parseStatisticsQuery } from "./application/statistics";
export type { AdminStatistics, RankRow, StatisticsActor, StatisticsDeps, StatisticsStore } from "./application/ports";

// Infrastructure
export { statisticsActor, statisticsDeps } from "./infrastructure/wiring";

// UI
export { ClientsBlock, PartnershipsBlock, RankingBlock, UsageBlock } from "./ui/statistics-blocks";
export { PausesBlock } from "./ui/pause-blocks";
