import { formatWait, RATE_LIMITS, type RateLimiter } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { networkNoticePrefsInput, type NetworkNoticePrefs } from "../domain/network-notice-prefs";

/** The signed-in account and the network of its ACTIVE profile (null when that profile is not a network administrator). */
export interface NetworkNoticeActor {
  accountId: string;
  networkId: string | null;
}

export interface NetworkNoticePrefsStore {
  /** Runs as the account's own session: RLS keeps it to its own rows of networks it administers. "forbidden" when the database refuses. */
  save(actor: { accountId: string }, networkId: string, prefs: NetworkNoticePrefs): Promise<"ok" | "forbidden">;
}

export interface NetworkNoticePrefsDeps {
  store: NetworkNoticePrefsStore;
  limiter: RateLimiter;
}

/** D181 - the administrator's own switches for the network of the active profile; never another account's, never another network's. */
export async function saveNetworkNoticePrefs(deps: NetworkNoticePrefsDeps, actor: NetworkNoticeActor, raw: Record<string, string>): Promise<Result<{ saved: true }>> {
  if (actor.networkId === null) return fail("FORBIDDEN");
  const parsed = networkNoticePrefsInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.accountProfileAccount, key: actor.accountId }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { message: `Muitas alterações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  return (await deps.store.save(actor, actor.networkId, parsed.data)) === "ok" ? ok({ saved: true }) : fail("FORBIDDEN");
}
