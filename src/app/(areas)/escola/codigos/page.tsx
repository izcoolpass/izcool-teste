import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { ActivationCodeForm, activationUrl, codeCandidates, membershipActor } from "@/modules/membership";
import { brand } from "@/shared/config/brand";
import { clientTerms } from "@/shared/domain/client-terms";
import { PageHeader } from "@/shared/ui/navigation";
import { issueActivationCodesAction } from "../actions";

export const metadata: Metadata = { title: "Códigos de ativação" };

/** Stitch 13 — printable one-time codes for cards without an account (US3.5). */
export default async function ActivationCodesPage() {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const candidates = schoolId ? await codeCandidates({ accountId: actor.accountId }, schoolId) : { withoutAccount: { student: 0, employee: 0 }, classGroups: [] };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Códigos de ativação"
        description="Para quem não tem e-mail cadastrado: cada código vale 30 dias, uma única vez, junto com o CPF e a data de nascimento."
      />
      <ActivationCodeForm
        action={issueActivationCodesAction}
        withoutAccount={candidates.withoutAccount}
        classGroups={candidates.classGroups}
        schoolName={actor.profile.scopeName}
        brandName={brand.name}
        activateUrl={activationUrl()}
        terms={clientTerms(actor.profile.clientKind)}
      />
    </div>
  );
}
