import type { NetworkPeriod } from "@/modules/tenancy";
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

/** Aggregates only: no member names, CPF or codes (D141). */
export interface StatisticsData {
  scopeName: string | null;
  /** Only when no client is chosen. */
  clients: { schools: number; stores: number; networks: number } | null;
  cards: { active: number; activated: number; withPhoto: number };
  usage: { uses: Pair; savedCents: Pair; courtesies: Pair };
  ranking: { schools: RankRow[]; stores: RankRow[]; offers: RankRow[] };
  partnerships: { started: number; ended: number; paused: number; pendingOffers: number };
  /** D142. `resumed` and `avgPauseSeconds` are for the period; the rest is "now". */
  pauses: {
    resumed: number;
    avgPauseSeconds: number | null;
    /** Stores whose every live partnership (active or paused) is paused. */
    pausedEverywhere: number;
    /** Stores paused in some schools and active in others. */
    pausedSomewhere: number;
    storesPausedByAdmin: number;
    /** Oldest first, at most 10. `since` is a Postgres timestamptz string. */
    pausedNow: { id: string; store: string; school: string; since: string }[];
  };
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
