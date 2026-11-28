import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { LinkStore } from "../application/ports";
import { deviceByTokenDigestSql, enrollSql, linkByCodeSql } from "./link-sql";

/** D139 — like the counter engine, the link runs as the system with NO actor: nobody at the counter has a session. */
const run = <T>(purpose: string, requestIp: string | null, work: Parameters<typeof withSystemTransaction<T>>[1]) =>
  withSystemTransaction({ actorAccountId: null, requestIp: requestIp ?? undefined, purpose: `counter link: ${purpose}` }, work);

export const linkStore: LinkStore = {
  linkByCode: (code) => run("resolve link", null, (tx) => linkByCodeSql(executorOf(tx), code)),
  deviceByTokenDigest: (linkId, digest) => run("resolve device", null, (tx) => deviceByTokenDigestSql(executorOf(tx), linkId, digest)),
  enroll: (input) => run("enroll device", input.requestIp, (tx) => enrollSql(executorOf(tx), input)),
};
