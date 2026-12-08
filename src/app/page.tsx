import { redirect } from "next/navigation";
import { AuthFrame, AuthHeading, enterSignedIn } from "@/modules/identity";
import { brand } from "@/shared/config/brand";
import { ButtonLink } from "@/shared/ui/button-link";

/** Public entry: signed-in users go to their profile; everyone else gets the two ways in. */
export default async function LandingPage() {
  if (await enterSignedIn()) redirect("/escolher-perfil");
  return (
    <AuthFrame>
      <AuthHeading title="Sua carteirinha digital" description={brand.tagline} />
      <ButtonLink href="/login" size="lg" block>
        Entrar
      </ButtonLink>
      <ButtonLink href="/ativar" variant="secondary" size="lg" block>
        Ativar com código da escola
      </ButtonLink>
    </AuthFrame>
  );
}
