import { notFound } from "next/navigation";
import { cache } from "react";
import { counterLinkDeps, currentAttendant, isLinkCode, offerBoard, openLink } from "@/modules/counter";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { log } from "@/shared/infrastructure/logger";

/**
 * D139 — the counter link of the URL and the device of the cookie, resolved once per request (layout,
 * page and actions share it). `state` is null when the link does not open; `closed` says why (D159:
 * `link_unknown` for an unknown or rotated code, `store_paused` for the current link of a paused store). Nothing here proves who the attendant is: the shift does, and
 * the database re-checks it on every action.
 */
export const linkSession = cache(async (code: string) => {
  // A code that is not shaped like one never reaches a cookie path or the database: same 404 as an unknown link.
  if (!isLinkCode(code)) notFound();
  const context = await requestContext();
  const request = { requestIp: context.ip, userAgent: context.userAgent };
  const deps = counterLinkDeps(code);
  const opening = await openLink(deps, code, request);
  const { state, closed } = opening;
  return { deps, opening, state, closed, actor: state?.actor ?? null, request };
});

export type LinkSession = Awaited<ReturnType<typeof linkSession>>;

/** The attendant of the live shift (or null), once per request: layout and page share one lookup and at most one `touchDevice`. */
export const linkAttendant = cache(async (code: string) => {
  const { deps, actor } = await linkSession(code);
  return actor ? currentAttendant(deps, actor) : null;
});

/** D166 — the benefits board, once per request: the menu mark (layout) and the page share it. Null when it cannot be read: the counter itself must never break for it. */
export const linkOfferBoard = cache(async (code: string) => {
  const { deps, actor } = await linkSession(code);
  if (!actor) return null;
  try {
    const board = await offerBoard(deps, actor);
    return board.success ? board.data : null;
  } catch (error) {
    log.warn("offer board unavailable", {}, error);
    return null;
  }
});
