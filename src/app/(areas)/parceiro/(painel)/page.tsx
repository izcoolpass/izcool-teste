import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { storeBenefits } from "@/modules/offers";
import { OnboardingChecklist, partnerActor, partnerLocations, partnerProfile, partnerStaff, storeOnboarding, storePartnerships } from "@/modules/partners";
import { AreaHome } from "../../../_shell/area-home";

export const metadata: Metadata = { title: "Painel da loja" };

/** The store owner starts here: what is left before the first discount can be registered at the counter. */
export default async function PartnerHome() {
  const actor = await requireActor("parceiro");
  const owner = partnerActor(actor);
  let checklist = null;
  if (owner.partnerId) {
    const viewer = { accountId: owner.accountId };
    const [profile, locations, staff, partnerships, offers] = await Promise.all([
      partnerProfile(viewer, owner.partnerId), partnerLocations(viewer, owner.partnerId), partnerStaff(viewer, owner.partnerId),
      storePartnerships(viewer, owner.partnerId), storeBenefits(viewer, owner.partnerId),
    ]);
    checklist = (
      <OnboardingChecklist
        partnerId={owner.partnerId}
        onboarding={storeOnboarding({
          activePartnership: partnerships.some((p) => p.status === "active"),
          phone: profile?.phone ?? null,
          whatsapp: profile?.whatsapp ?? null,
          locations: locations.length,
          activeStaff: staff.filter((s) => s.status === "active").length,
          offers: offers.length,
        })}
      />
    );
  }
  return <AreaHome actor={actor} description="Perfil, endereços, atendentes e ofertas da loja." top={checklist} />;
}
