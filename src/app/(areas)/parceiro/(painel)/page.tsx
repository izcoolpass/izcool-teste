import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { storeBenefits } from "@/modules/offers";
import { OnboardingChecklist, PartnershipNoticeBanner, partnerActor, partnerLocations, partnerProfile, partnerStaff, storeOnboarding, storePartnershipNotices, storePartnerships } from "@/modules/partners";
import { storePainel, StorePainelBlocks } from "@/modules/statistics";
import { log } from "@/shared/infrastructure/logger";
import { Alert } from "@/shared/ui/alert";
import { AreaHome } from "../../../_shell/area-home";

export const metadata: Metadata = { title: "Painel da loja" };

/** The store owner starts here: paused or ended parcerias first, the first steps while open, then the month's summary. */
export default async function PartnerHome() {
  const actor = await requireActor("parceiro");
  const owner = partnerActor(actor);
  if (!owner.partnerId) return <AreaHome actor={actor} description="O resumo da loja e o que pede a sua atenção." />;
  const viewer = { accountId: owner.accountId };
  const [profile, locations, staff, partnerships, offers, notices, summary] = await Promise.all([
    partnerProfile(viewer, owner.partnerId), partnerLocations(viewer, owner.partnerId), partnerStaff(viewer, owner.partnerId),
    storePartnerships(viewer, owner.partnerId), storeBenefits(viewer, owner.partnerId), storePartnershipNotices(viewer, owner.partnerId),
    // A failed summary costs its own block only: the banner and the first steps still render.
    storePainel(actor).catch((error: unknown) => {
      log.warn("store painel unavailable", {}, error);
      return undefined;
    }),
  ]);
  const onboarding = storeOnboarding({
    partnerships: partnerships.map((p) => p.status),
    phone: profile?.phone ?? null,
    whatsapp: profile?.whatsapp ?? null,
    locations: locations.length,
    activeStaff: staff.filter((s) => s.status === "active").length,
    offers: offers.length,
  });
  return (
    <AreaHome
      actor={actor}
      description="O resumo da loja neste mês e o que pede a sua atenção."
      top={
        <>
          <PartnershipNoticeBanner notices={notices} />
          <OnboardingChecklist partnerId={owner.partnerId} onboarding={onboarding} />
          {summary ? (
            <StorePainelBlocks summary={summary} />
          ) : summary === undefined ? (
            <Alert tone="warning" title="Não foi possível carregar o resumo da loja">
              O restante do painel continua funcionando. Atualize a página em instantes.
            </Alert>
          ) : null}
        </>
      }
    />
  );
}
