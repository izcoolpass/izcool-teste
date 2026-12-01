import "server-only";
import { rateLimiter } from "@/modules/security";
import type { FeedbackDeps, Viewer } from "../application/ports";
import { feedbackStore } from "./feedback-store";

export function feedbackDeps(): FeedbackDeps {
  return { store: feedbackStore, limiter: rateLimiter };
}

/** The signed-in account, structurally typed so this module never imports identity. */
export function feedbackViewer(actor: { accountId: string; requestIp?: string | null }): Viewer {
  return { accountId: actor.accountId, requestIp: actor.requestIp ?? null };
}
