import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { linkPath, OfferBoardPage } from "@/modules/counter";
import { markOffersSeenAction } from "../actions";
import { linkAttendant, linkOfferBoard } from "../session";

export const metadata: Metadata = { title: "Parcerias" };

/** D166 — every benefit the store gives, per institution, and what changed. Read-only, for the attendant of the live shift. */
export default async function LinkPartnershipsPage({ params }: PageProps<"/balcao/[codigo]/parcerias">) {
  const { codigo } = await params;
  // No live shift, or a link or device that does not open: the counter's own page explains what to do.
  if (!(await linkAttendant(codigo))) redirect(linkPath(codigo) as Route);
  return <OfferBoardPage board={await linkOfferBoard(codigo)} href={`${linkPath(codigo)}/parcerias`} markSeen={markOffersSeenAction.bind(null, codigo)} />;
}
