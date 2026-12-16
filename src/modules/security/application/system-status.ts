import { fail, ok, type Result } from "@/shared/kernel/result";
import type { JobRow } from "../domain/jobs";
import type { SecurityViewer } from "./views";

export interface SystemStatus {
  jobs: JobRow[];
  emails: { waiting: number; oldestWaitingAt: string | null; failed: number };
  /** Last 7 days. */
  week: { errors: number; reports: number; critical: number };
}

export interface SystemReads {
  status(): Promise<SystemStatus>;
}

/** D173 — the platform's own health, for the super admin only. */
export async function systemStatus(reads: SystemReads, viewer: SecurityViewer): Promise<Result<SystemStatus>> {
  if (!viewer.isSuperAdmin) return fail("FORBIDDEN");
  return ok(await reads.status());
}
