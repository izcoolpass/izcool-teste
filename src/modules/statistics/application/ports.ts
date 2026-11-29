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

export interface StatisticsStore {
  /** The super admin check runs inside the same transaction as the reads. */
  read(actor: StatisticsActor, period: NetworkPeriod, scope: StatisticsScope | null): Promise<StatisticsData | "forbidden" | "not_found">;
}

export interface StatisticsDeps {
  store: StatisticsStore;
}
