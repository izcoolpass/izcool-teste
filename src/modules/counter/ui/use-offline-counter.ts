"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Result } from "@/shared/kernel/result";
import { isNetworkFailure } from "@/shared/ui/network-guard";
import { useOnline } from "@/shared/ui/shell/online-status";
import type { OfflineSnapshot, OfflineSnapshotView, OfflineSyncSummary } from "../application/offline";
import { expiredText, GONE_TEXT, groupByToken, mergeSummaries, canRegister, isExpired, type PendingUse, removeAnswered, removeBatch, splitExpired, syncSummaryText } from "./offline-logic";
import { offlineStore } from "./offline-store";
import { setNetworkDown, useNetworkDown } from "./network-down";

export type SnapshotAction = () => Promise<Result<OfflineSnapshotView>>;
export type SyncAction = (payload: unknown) => Promise<Result<OfflineSyncSummary>>;
export type NewUse = Pick<PendingUse, "code" | "benefitId" | "purchaseCents">;

const HOUR = 60 * 60_000;

/**
 * D156 — the device side of the offline counter: keeps the list fresh while online and the shift is live, holds the
 * pending queue, wipes on every end condition, and syncs when the internet is back. `live` is false once the shift is
 * over: the list goes, the pending uses stay until the server has decided them.
 */
export function useOfflineCounter({ code, live, snapshotAction, syncAction }: { code: string; live: boolean; snapshotAction: SnapshotAction; syncAction: SyncAction }) {
  const navigatorOnline = useOnline();
  const store = useMemo(() => offlineStore(code), [code]);
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [pending, setPendingState] = useState<PendingUse[]>([]);
  const pendingRef = useRef<PendingUse[]>([]);
  const [loaded, setLoaded] = useState(false);
  const netDown = useNetworkDown();
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const snapshotRef = useRef<OfflineSnapshot | null>(null);
  const syncRef = useRef<() => Promise<void>>(async () => {});
  const online = navigatorOnline && !netDown;

  const setPending = useCallback(async (list: PendingUse[]) => {
    pendingRef.current = list;
    setPendingState(list);
    await store.putPending(list);
  }, [store]);

  const dropSnapshot = useCallback(async () => {
    setSnapshot(null);
    await store.wipeSnapshot();
  }, [store]);

  useEffect(() => {
    void (async () => {
      const [saved, queue] = await Promise.all([store.snapshot(), store.pending()]);
      pendingRef.current = queue;
      setPendingState(queue);
      const usable = saved && live && !isExpired(saved, Date.now());
      setSnapshot(usable ? saved : null);
      if (saved && !usable) await store.wipeSnapshot();
      setLoaded(true);
    })();
  }, [store, live]);

  const refresh = useCallback(async () => {
    try {
      await syncRef.current();
      const result = await snapshotAction();
      setNetworkDown(false);
      if (!live) return; // a probe after the shift ended: any answer proves the network is back, and there is no list to keep
      // No live shift any more: the list goes, the pending uses stay (the sync is the device's, not the shift's).
      if (!result.success) return result.error.code === "UNAUTHENTICATED" ? await dropSnapshot() : undefined;
      // Flag off: the list goes; pending uses with a valid token may still sync.
      if (result.data.disabled) return await dropSnapshot();
      await store.putSnapshot(result.data);
      setSnapshot(result.data);
    } catch (error) {
      if (isNetworkFailure(error, navigator.onLine)) setNetworkDown(true);
    }
  }, [snapshotAction, store, dropSnapshot, live]);

  useEffect(() => {
    // Without a shift the probe still runs while the flag is set, so the auto-sync comes back without a reload.
    if (!loaded || !navigatorOnline || (!live && !netDown)) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), netDown ? 30_000 : HOUR);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [loaded, live, navigatorOnline, netDown, refresh]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // An expired list is never offered; the stored copy goes with it.
  const expired = snapshot !== null && isExpired(snapshot, now);
  useEffect(() => {
    if (expired) void store.wipeSnapshot();
  }, [expired, store]);

  const syncNow = useCallback(async () => {
    if (busy.current || pendingRef.current.length === 0) return;
    busy.current = true;
    setSyncing(true);
    const notes: string[] = [];
    const parts: OfflineSyncSummary[] = [];
    try {
      const { valid, expired } = splitExpired(pendingRef.current, Date.now());
      if (expired.length > 0) {
        await setPending(valid);
        notes.push(expiredText(expired.length));
      }
      for (const batch of groupByToken(valid)) {
        const result = await syncAction(batch);
        if (result.success) {
          await setPending(removeAnswered(pendingRef.current, result.data));
          parts.push(result.data);
        } else if (result.error.code === "UNAUTHENTICATED") {
          // The whole batch was refused: its list and its uses are no good any more.
          await setPending(removeBatch(pendingRef.current, batch));
          // Only the list this batch belongs to goes; a newer list stays.
          if (batch.syncToken === snapshotRef.current?.syncToken) await dropSnapshot();
          notes.push(GONE_TEXT);
        } else {
          notes.push(result.error.message);
          break;
        }
      }
    } catch (error) {
      if (isNetworkFailure(error, navigator.onLine)) setNetworkDown(true);
    } finally {
      busy.current = false;
      setSyncing(false);
      const text = [parts.length ? syncSummaryText(mergeSummaries(parts)) : "", ...notes].filter(Boolean).join(" ");
      if (text) setSummary(text);
    }
  }, [syncAction, setPending, dropSnapshot]);
  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);
  useEffect(() => {
    syncRef.current = syncNow;
  }, [syncNow]);

  useEffect(() => {
    if (loaded && online && pending.length > 0) void syncNow();
  }, [loaded, online, pending.length, syncNow]);

  const register = useCallback(async (use: NewUse): Promise<boolean> => {
    if (!snapshot || !canRegister(snapshot, pendingRef.current.length, Date.now())) return false;
    const item: PendingUse = { clientId: crypto.randomUUID(), at: new Date().toISOString(), staffId: snapshot.attendant.id, syncToken: snapshot.syncToken, issuedAt: snapshot.issuedAt, shiftEndsAt: snapshot.shiftEndsAt, ...use };
    await setPending([...pendingRef.current, item]);
    return true;
  }, [snapshot, setPending]);

  return { offline: !online, snapshot: expired ? null : snapshot, pending, syncing, summary, now, register, syncNow, dismissSummary: () => setSummary(null) };
}
