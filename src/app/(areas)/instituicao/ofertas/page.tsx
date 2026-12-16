import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { offerModerator, ReviewList, schoolBenefits } from "@/modules/offers";
import { clientTerms } from "@/shared/domain/client-terms";
import { PageHeader } from "@/shared/ui/navigation";
import { reviewBenefitAction } from "../actions";

export const metadata: Metadata = { title: "Ofertas das lojas" };

const logoUrl = (path: string) => `/api/parceiros/${path}`;

/** D103 — the offers of the stores partnered with this school: approve, or refuse with a reason. */
export default async function SchoolOffersPage() {
  const session = await requireActor("escola");
  const actor = offerModerator(session);
  const t = clientTerms(session.profile.clientKind);
  if (!actor.schoolId) notFound();
  const offers = await schoolBenefits({ accountId: actor.accountId }, actor.schoolId, logoUrl);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Ofertas das lojas" description={t.kind === "school" ? "Ofertas que as lojas parceiras criaram para os alunos e funcionários da escola." : "Ofertas que as lojas parceiras criaram para os colaboradores da empresa."} />
      <ReviewList offers={offers} action={reviewBenefitAction} canReview={actor.isCoordinator} terms={t} />
    </div>
  );
}
