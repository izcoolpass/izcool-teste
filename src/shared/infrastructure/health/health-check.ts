import { APP_VERSION } from "@/shared/config/version";
import { fail, ok, type Result } from "@/shared/kernel/result";

export interface HealthData {
  status: "ok";
  version: string;
  commit: string;
  env: string;
}

export interface HealthDeps {
  /** Runs `select 1` (or any cheap round trip) against the database. */
  ping: () => Promise<unknown>;
  timeoutMs: number;
  /** The deployment's full git SHA, when the platform provides one. */
  commit: string | undefined;
  env: string;
  /** Called with the reason when the check fails (the route logs it). */
  onFailure?: (error: unknown) => void;
}

/** First 7 characters of the commit, or "local" outside a deployment. */
export function shortCommit(sha: string | undefined): string {
  const trimmed = sha?.trim();
  return trimmed ? trimmed.slice(0, 7) : "local";
}

/** Liveness + database reachability. Never throws; a hung database ends in UNAVAILABLE after `timeoutMs`. */
export async function checkHealth(deps: HealthDeps): Promise<Result<HealthData>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`database ping exceeded ${deps.timeoutMs} ms`)), deps.timeoutMs);
    });
    await Promise.race([deps.ping(), expired]);
    return ok({ status: "ok", version: APP_VERSION, commit: shortCommit(deps.commit), env: deps.env });
  } catch (error) {
    deps.onFailure?.(error);
    return fail("UNAVAILABLE");
  } finally {
    clearTimeout(timer);
  }
}
