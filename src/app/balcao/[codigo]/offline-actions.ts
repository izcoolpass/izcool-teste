"use server";

import { getOfflineSnapshot, isLinkCode, offlineLinkDeps, syncOfflineUses, type OfflineSnapshotView, type OfflineSyncSummary } from "@/modules/counter";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { linkSession } from "./session";

/**
 * D156 — the offline counter of one link. Both actions re-resolve the device from its cookie. A device that is gone
 * (revoked, link rotated, store paused) answers `disabled` for the list and UNAUTHENTICATED for the sync: the client wipes
 * what it holds in both cases.
 */

export async function offlineSnapshotAction(code: string): Promise<Result<OfflineSnapshotView>> {
  if (!isLinkCode(code)) return fail("NOT_FOUND");
  const { actor } = await linkSession(code);
  if (!actor) return ok({ disabled: true });
  return getOfflineSnapshot(offlineLinkDeps(code), actor);
}

/** `payload`: `{ syncToken, issuedAt, staffId, items }` of one list; authenticated by the device and the list's token, not the shift. */
export async function offlineSyncAction(code: string, payload: unknown): Promise<Result<OfflineSyncSummary>> {
  if (!isLinkCode(code)) return fail("NOT_FOUND");
  const { actor } = await linkSession(code);
  if (!actor) return fail("UNAUTHENTICATED", { message: "Este aparelho não está mais liberado." });
  return syncOfflineUses(offlineLinkDeps(code), actor, payload);
}
