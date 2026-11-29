// Domain
export { growth, HOUR_BANDS, ownScope, pauseDuration, pickScope, SCOPE_KINDS, WEEKDAYS, type ScopeKind, type StatisticsScope } from "./domain/statistics";

// Use cases (called by the admin page with `statisticsDeps()` / `statisticsActor()`)
export { adminStatistics, ownStatistics, parseStatisticsQuery } from "./application/statistics";
export type { AdminStatistics, DependentsStatistics, OwnStatistics, OwnStatisticsActor, RankRow, StatisticsActor, StatisticsDeps, StatisticsStore } from "./application/ports";

// Infrastructure
export { ownStatisticsActor, statisticsActor, statisticsDeps } from "./infrastructure/wiring";

// UI
export { ClientsBlock, PartnershipsBlock, RankingBlock, UsageBlock } from "./ui/statistics-blocks";
export { PausesBlock } from "./ui/pause-blocks";
export { DependentsBlock } from "./ui/dependents-block";
export { CardsBlock, OwnRankingBlock, RhythmBlock } from "./ui/own-blocks";
