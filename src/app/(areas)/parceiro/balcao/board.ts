import "server-only";
import { cache } from "react";
import { counterActor, counterDeps, offerBoard } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { log } from "@/shared/infrastructure/logger";

/** D166 — the benefits board, once per request: the menu mark (layout) and the page share it. Null when it cannot be read: the counter itself must never break for it. */
export const ownerOfferBoard = cache(async () => {
  const actor = counterActor(await requireActor("parceiro"));
  try {
    const board = await offerBoard(counterDeps(), actor);
    return board.success ? board.data : null;
  } catch (error) {
    log.warn("offer board unavailable", {}, error);
    return null;
  }
});
