import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { OfflineStore } from "../application/ports";
import { notifyRefusedSql, recordSyncSql, snapshotDataSql, syncItemSql } from "./offline-sql";

const run = <T>(purpose: string, requestIp: string | null, work: Parameters<typeof withSystemTransaction<T>>[1]) =>
  withSystemTransaction({ actorAccountId: null, requestIp: requestIp ?? undefined, purpose: `counter offline: ${purpose}` }, work);

export const offlineStore: OfflineStore = {
  snapshotData: (device) => run("snapshot", device.requestIp, (tx) => snapshotDataSql(executorOf(tx), device)),
  syncItem: (device, attendant, item, outOfWindow) => run("sync item", device.requestIp, (tx) => syncItemSql(executorOf(tx), device, attendant, item, outOfWindow)),
  notifyRefused: (device, schoolId, count, body) => run("notify refused", device.requestIp, (tx) => notifyRefusedSql(executorOf(tx), device, schoolId, count, body)),
  recordSync: (device, counts) => run("record sync", device.requestIp, (tx) => recordSyncSql(executorOf(tx), device, counts)),
};
