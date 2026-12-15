import type { ClosureRequestStatus, SoleAdminScope } from "../domain/closure";

/** The admin who acts; the audit author. */
export interface DeskActor {
  accountId: string;
  requestIp: string | null;
}

export interface ClosureRow {
  id: string;
  accountId: string;
  fullName: string;
  email: string;
  status: ClosureRequestStatus;
  /** ISO-8601. */
  createdAt: string;
  closedAt: string | null;
}

export interface ClosurePage {
  rows: ClosureRow[];
  total: number;
  page: number;
  pageCount: number;
}

export interface ClosureRecord extends ClosureRow {
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  bestTime: string | null;
  message: string;
  internalNote: string | null;
  closeReason: string | null;
  /** The person took the request back (no admin closed it). */
  withdrawn: boolean;
  closedByName: string | null;
}

export interface ClosureDetail extends ClosureRecord {
  /** One block of readable lines per ACTIVE role: scope, plan and contract, as in the D161 e-mail. */
  roles: string[][];
  /** What blocks the conclusion today. The conclusion checks it again inside its transaction. */
  soleAdminOf: SoleAdminScope[];
}

export type ConcludeOutcome = { kind: "ok"; rolesRemoved: number } | { kind: "not_open" } | { kind: "sole_admin"; scopes: SoleAdminScope[] };

/** Every write takes the request AND its account: a request id of somebody else matches nothing. */
export interface ClosureDesk {
  openCount(): Promise<number>;
  /** Open ones first (oldest first), then the closed ones (newest first). */
  list(page: number): Promise<ClosurePage>;
  find(requestId: string): Promise<ClosureRecord | null>;
  rolesOf(accountId: string): Promise<string[][]>;
  soleAdminOf(accountId: string): Promise<SoleAdminScope[]>;
  /** ONE transaction: status and note + audit (never the note's text). False when the request is not open. */
  progress(target: ClosureTarget, change: { status: "new" | "in_contact"; note: string }, actor: DeskActor): Promise<boolean>;
  /** ONE transaction: cancelled + audit + e-mail to the person. False when the request is not open. */
  cancel(target: ClosureTarget, reason: string, actor: DeskActor): Promise<boolean>;
  /** ONE transaction: sole-admin check under lock, roles revoked, sessions ended, concluded + audit + e-mail. */
  conclude(target: ClosureTarget, reason: string, actor: DeskActor): Promise<ConcludeOutcome>;
}

export interface ClosureTarget {
  requestId: string;
  accountId: string;
}
