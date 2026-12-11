import type { RateLimiter } from "@/modules/security";
import type { NetworkPeriod } from "@/modules/tenancy";
import type { BusinessMetrics } from "../domain/business";
import type { HealthScore } from "../domain/health";
import type { ReportMonth } from "../domain/report-month";
import type { StatisticsScope } from "../domain/statistics";

/** Who is acting. `isSuperAdmin` is decided by the adapter from the verified session, never from input. */
export interface StatisticsActor {
  accountId: string;
  isSuperAdmin: boolean;
}

export interface Pair {
  current: number;
  previous: number;
}

export interface RankRow {
  id: string;
  name: string;
  /** Second line: the store of an offer. */
  detail: string | null;
  uses: number;
}

/** One store's NPS (D152). Only stores with enough answers are listed, so `score` is always a number. */
export interface NpsRow {
  id: string;
  name: string;
  answers: number;
  /** -100 to 100. */
  score: number;
}

/** One school's health (D151); `health` is null while it has no active card ("sem dados"). */
export interface HealthRow {
  id: string;
  name: string;
  health: HealthScore | null;
}

export interface HealthStatistics {
  /** Lowest score first, at most 10, only schools with data. */
  ranking: HealthRow[];
  withoutData: number;
  /** Set only when the view is narrowed to one school. */
  school: HealthRow | null;
}

/** Aggregates only: no member names, CPF or codes (D141). */
export interface StatisticsData {
  scopeName: string | null;
  /** Only when no client is chosen. */
  clients: { schools: number; stores: number; networks: number } | null;
  cards: { active: number; activated: number; withPhoto: number };
  usage: { uses: Pair; savedCents: Pair; courtesies: Pair };
  ranking: { schools: RankRow[]; stores: RankRow[]; offers: RankRow[] };
  partnerships: { started: number; ended: number; paused: number; pendingOffers: number };
  /** D142. `started`, `startedByStore`, `resumed` and `avgPauseSeconds` are for the period; the rest is "now". */
  pauses: {
    /** Partnerships that went from active to paused in the period (seed inserts and store-level pauses excluded). */
    started: number;
    /** Of `started`, the ones the store paused itself; the rest were paused by the school (or the platform). */
    startedByStore: number;
    /** Paused partnerships that became active again in the period. */
    resumed: number;
    /** Pauses that closed in the period (resumed or ended), from the pause to its close. */
    avgPauseSeconds: number | null;
    /** Stores whose every live partnership (active or paused) is paused. */
    pausedEverywhere: number;
    /** Stores paused in some schools and active in others. */
    pausedSomewhere: number;
    storesPausedByAdmin: number;
    /** Oldest first, at most 10. `since` is an ISO instant; `reason` is null on pauses made before reasons were asked. */
    pausedNow: { id: string; store: string; school: string; since: string; by: "school" | "partner" | "platform" | null; reason: string | null }[];
  };
  /** D151. Platform-wide only: null when the view is narrowed to one client. */
  business: BusinessMetrics | null;
  /** D151. Null for a store (health is a school notion). */
  health: HealthStatistics | null;
  /** D152. Stores with enough answers in the period. */
  nps: NpsRow[];
}

export interface AdminStatistics extends StatisticsData {
  period: NetworkPeriod;
  scope: StatisticsScope | null;
}

/** A school or store reading its own numbers: `scope` comes from the verified session profile, never from input. */
export interface OwnStatisticsActor {
  accountId: string;
  scope: StatisticsScope | null;
}

/**
 * The numbers a school or a store sees about itself. School: cards, usage, top stores and offers. Store: usage,
 * top schools, offers and attendants, and when uses happen. Never a member's name, CPF, code or photo (D105).
 */
export interface OwnStatisticsData {
  scopeName: string;
  usage: StatisticsData["usage"];
  /** School only. */
  cards: StatisticsData["cards"] | null;
  /** School: stores and offers. Store: schools, offers and attendants. Lists that do not apply are empty. */
  ranking: { schools: RankRow[]; stores: RankRow[]; offers: RankRow[]; staff: RankRow[] };
  /** Store only: approved uses per ISO weekday (index 0 = Monday) and per 3-hour band (index 0 = 00h–03h), São Paulo time. */
  rhythm: { byWeekday: number[]; byBand: number[] } | null;
  /** School only (D144). */
  dependents: DependentsStatistics | null;
  /** D152. A store: itself (empty while it has too few answers). A school: its stores with enough answers. */
  nps: NpsRow[];
  /** Store only: distinct cards with an approved use in the period. */
  customers: number | null;
}

/** School only, D144. "Now" counts of dependents plus the uses of the period, dependents against holders (students and employees). */
export interface DependentsStatistics {
  enabled: boolean;
  /** Approved links whose dependent card is active. */
  active: number;
  pending: number;
  /** Active dependents by the type of the slot they hold. */
  free: number;
  paid: number;
  usage: { dependents: UseTotals; holders: UseTotals };
}

export interface UseTotals {
  uses: number;
  savedCents: number;
}

export interface OwnStatistics extends OwnStatisticsData {
  period: NetworkPeriod;
  scope: StatisticsScope;
}

export interface StatisticsStore {
  /** The super admin check runs inside the same transaction as the reads. */
  read(actor: StatisticsActor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData | "forbidden" | "not_found">;
  /** The role behind `actor.scope` is re-checked inside the same transaction as the reads. */
  readOwn(actor: OwnStatisticsActor & { scope: StatisticsScope }, period: NetworkPeriod): Promise<OwnStatisticsData | "forbidden">;
}

export interface StatisticsDeps {
  store: StatisticsStore;
}

/** D153: the same own numbers for one whole month, and the day-1 notices. Kept apart from StatisticsStore so the screens' port stays small. */
export interface ReportStore {
  /** The role behind `actor.scope` is re-checked inside the same transaction as the reads. */
  readOwnMonth(actor: OwnStatisticsActor & { scope: StatisticsScope }, month: ReportMonth): Promise<OwnStatisticsData | "forbidden">;
  /**
   * One transaction: marks every active school_admin and partner_owner account not yet marked for `month`, and writes
   * their notification and e-mail (outbox) in the same statement. Returns how many accounts were newly notified.
   */
  queueNotices(notice: { month: ReportMonth; label: string; title: string; body: string }): Promise<number>;
}

/** What the PDF is drawn from: the month's own numbers and who they belong to. */
export interface MonthlyReport {
  month: ReportMonth;
  label: string;
  kind: "escola" | "loja";
  /** dd/mm/aaaa, São Paulo: card counts are "now", so the report says when it was made. */
  generatedOn: string;
  data: OwnStatisticsData;
}

export interface ReportDeps {
  store: ReportStore;
  limiter: RateLimiter;
  render(report: MonthlyReport): Promise<Uint8Array>;
  now(): Date;
}
