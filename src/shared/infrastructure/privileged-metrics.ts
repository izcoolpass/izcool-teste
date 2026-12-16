import "server-only";
import { after } from "next/server";
import type { MetricCounter, MetricHit } from "@/shared/domain/metrics";
import { digest } from "./crypto/pii";
import { executorOf } from "./db/executor";
import { withSystemTransaction } from "./db/privileged";
import { serverEnv } from "./env";
import { log } from "./logger";
import { countMetricsSql } from "./metrics-sql";

async function write(hits: readonly MetricHit[]): Promise<void> {
  try {
    const sealed = hits.map((h) => (h.once ? { ...h, once: digest(`metric\u0000${h.metric}\u0000${h.once}`, serverEnv().PII_HMAC_KEY, "rate_limit") } : h));
    await withSystemTransaction({ actorAccountId: null, purpose: "metrics: count (D174)" }, (tx) => countMetricsSql(executorOf(tx), sealed));
  } catch (error) {
    // A number lost is never worth an error on the person's screen.
    log.warn("metric not counted", { metrics: [...new Set(hits.map((h) => h.metric))].join(",") }, error);
  }
}

/** D174 — the live counter: writes after the response, in its own transaction. Outside a request it writes at once. */
export const metricCounter: MetricCounter = {
  count(hits) {
    if (hits.length === 0) return;
    try {
      after(() => write(hits));
    } catch {
      void write(hits);
    }
  },
};
