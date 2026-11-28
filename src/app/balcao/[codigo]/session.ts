import { notFound } from "next/navigation";
import { cache } from "react";
import { counterLinkDeps, currentAttendant, isLinkCode, linkActor, openLink } from "@/modules/counter";
import { requestContext } from "@/shared/infrastructure/http/request-context";

/**
 * D139 — the counter link of the URL and the device of the cookie, resolved once per request (layout,
 * page and actions share it). `state` is null for an unknown, rotated or paused link: every page then
 * answers 404, the same for all three. Nothing here proves who the attendant is: the shift does, and
 * the database re-checks it on every action.
 */
export const linkSession = cache(async (code: string) => {
  // A code that is not shaped like one never reaches a cookie path or the database: same 404 as an unknown link.
  if (!isLinkCode(code)) notFound();
  const context = await requestContext();
  const request = { requestIp: context.ip, userAgent: context.userAgent };
  const deps = counterLinkDeps(code);
  const state = await openLink(deps, code, request);
  return { deps, state, actor: linkActor(state), request };
});

export type LinkSession = Awaited<ReturnType<typeof linkSession>>;

/** The attendant of the live shift (or null), once per request: layout and page share one lookup and at most one `touchDevice`. */
export const linkAttendant = cache(async (code: string) => {
  const { deps, actor } = await linkSession(code);
  return actor ? currentAttendant(deps, actor) : null;
});
