import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { CounterDevice, CounterStore } from "../application/ports";
import { attendantByPinSql, attendantSql, cancelSql, confirmSql, lookupSql, recentSql } from "./counter-sql";
import { markOffersSeenSql, offerBoardSql } from "./offer-board-sql";

/**
 * The counter engine runs as the system with NO actor: a session cannot read members, and an owner
 * id on the connection would make the benefits guard refuse the counter's own bookkeeping. The
 * device, the attendant and the store are re-checked in SQL; the use case already checked the shift.
 */
const run = <T>(purpose: string, device: Pick<CounterDevice, "requestIp"> | null, work: Parameters<typeof withSystemTransaction<T>>[1]) =>
  withSystemTransaction({ actorAccountId: null, requestIp: device?.requestIp ?? undefined, purpose: `counter: ${purpose}` }, work);

export const counterStore: CounterStore = {
  attendantByPin: (partnerId, pinDigest, deviceId) => run("open shift", null, (tx) => attendantByPinSql(executorOf(tx), partnerId, pinDigest, deviceId)),
  attendant: (partnerId, staffId, deviceId) => run("check attendant", null, (tx) => attendantSql(executorOf(tx), partnerId, staffId, deviceId)),
  lookup: (device, attendant, target, digest) => run("lookup", device, (tx) => lookupSql(executorOf(tx), device, attendant, target, digest)),
  confirm: (device, attendant, request) => run("confirm use", device, (tx) => confirmSql(executorOf(tx), device, attendant, request)),
  cancel: (device, attendant, id, reason) => run("cancel use", device, (tx) => cancelSql(executorOf(tx), device, attendant, id, reason)),
  recent: (device, attendant) => run("recent uses", device, (tx) => recentSql(executorOf(tx), device, attendant)),
  offerBoard: (device, attendant) => run("offer board", device, (tx) => offerBoardSql(executorOf(tx), device.partnerId, attendant)),
  markOffersSeen: (device, attendant) => run("offers seen", device, (tx) => markOffersSeenSql(executorOf(tx), device.partnerId, attendant)),
};
