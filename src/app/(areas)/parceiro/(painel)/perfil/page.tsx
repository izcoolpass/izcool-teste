import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { PartnerProfileForm, partnerActor, partnerCategories, partnerProfile } from "@/modules/partners";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { isDemoMode } from "@/shared/infrastructure/env";
import { LogoUpload } from "@/shared/ui/logo-upload";
import { PageHeader } from "@/shared/ui/navigation";
import { removeLogoAction, updateProfileAction, uploadLogoAction } from "../actions";

export const metadata: Metadata = { title: "Perfil da loja" };

const LOGO_COPY = {
  title: "Logo da loja",
  help: "PNG, JPG ou WebP com fundo transparente, até 2 MB. O logo aparece inteiro, num quadrado branco.",
  alt: "Logo atual da loja",
  updated: "O catálogo já mostra o logo novo.",
} as const;

/** US6.3 — the store profile that members see in the catalog. */
export default async function StoreProfilePage() {
  const actor = partnerActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const [profile, categories] = await Promise.all([partnerProfile({ accountId: actor.accountId }, actor.partnerId), partnerCategories({ accountId: actor.accountId })]);
  if (!profile) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Perfil da loja" description="Como a loja aparece no catálogo das instituições parceiras." />
      <PartnerProfileForm
        profile={profile}
        categories={categories}
        action={updateProfileAction}
        logo={<LogoUpload logoUrl={profile.logoUrl} upload={uploadLogoAction} remove={removeLogoAction} disabled={isDemoMode()} copy={LOGO_COPY} note={isDemoMode() ? DEMO_NO_UPLOAD : undefined} />}
      />
    </div>
  );
}
