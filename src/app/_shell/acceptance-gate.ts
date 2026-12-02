import "server-only";
import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { pendingAcceptances, privacyDeps } from "@/modules/privacy";
import type { Area } from "@/shared/domain/access";
import { acceptanceUrl } from "@/shared/kernel/acceptance-path";

/**
 * D126 gate: after the area's own checks, a person with a legal document to accept goes to /aceite
 * and comes back to the page they asked for (`x-pathname` is set by the proxy and never client-sent).
 * One query when nothing is pending. Never used by /admin or /aceite, so there is no loop.
 */
export async function requireAcceptance(area: Area): Promise<void> {
  const actor = await requireActor(area);
  if (actor.impersonation) return; // D157: the admin does not accept the person's terms; nothing is asked in their name
  const pending = await pendingAcceptances(privacyDeps(), actor.accountId);
  if (pending.length === 0) return;
  redirect(acceptanceUrl((await headers()).get("x-pathname")) as Route);
}
