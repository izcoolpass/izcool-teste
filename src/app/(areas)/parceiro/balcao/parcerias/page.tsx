import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { counterActor, counterDeps, currentAttendant, OfferBoardPage, PinPad } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { markOffersSeenAction, startShiftAction } from "../actions";
import { ownerOfferBoard } from "../board";

export const metadata: Metadata = { title: "Parcerias" };

/** D166 — the same page as the attendant's link, on the owner's counter. */
export default async function CounterPartnershipsPage() {
  const actor = counterActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  if (!(await currentAttendant(counterDeps(), actor))) return <PinPad action={startShiftAction} />;
  return <OfferBoardPage board={await ownerOfferBoard()} href="/parceiro/balcao/parcerias" markSeen={markOffersSeenAction} />;
}
