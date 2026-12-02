import type { OfflineSnapshot } from "../application/offline";
import type { PendingUse } from "./offline-logic";

/**
 * D156 — the counter page's own IndexedDB (never the service worker cache): one key-value store, two keys per
 * counter link. Every call survives a browser without IndexedDB (private window, blocked data): reads give
 * nothing and writes do nothing, so the counter just behaves as it did before.
 */

const DB_NAME = "izcool-offline";
const STORE = "kv";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | IDBRequest<T>[]): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const requests = [work(tx.objectStore(STORE))].flat();
      tx.oncomplete = () => {
        db.close();
        resolve(requests[0]?.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    return undefined;
  }
}

export interface OfflineStore {
  snapshot(): Promise<OfflineSnapshot | null>;
  putSnapshot(snapshot: OfflineSnapshot): Promise<void>;
  pending(): Promise<PendingUse[]>;
  putPending(list: readonly PendingUse[]): Promise<void>;
  /** The list only; pending uses stay until the server has decided them. */
  wipeSnapshot(): Promise<void>;
  /** Everything the device holds for this link. */
  wipe(): Promise<void>;
}

export function offlineStore(code: string): OfflineStore {
  const snapshotKey = `snapshot:${code}`;
  const pendingKey = `pending:${code}`;
  return {
    snapshot: async () => ((await run("readonly", (s) => s.get(snapshotKey))) as OfflineSnapshot | undefined) ?? null,
    putSnapshot: async (snapshot) => void (await run("readwrite", (s) => s.put(snapshot, snapshotKey))),
    pending: async () => ((await run("readonly", (s) => s.get(pendingKey))) as PendingUse[] | undefined) ?? [],
    putPending: async (list) => void (await run("readwrite", (s) => s.put([...list], pendingKey))),
    wipeSnapshot: async () => void (await run("readwrite", (s) => s.delete(snapshotKey))),
    wipe: async () => void (await run("readwrite", (s) => [s.delete(snapshotKey), s.delete(pendingKey)])),
  };
}
