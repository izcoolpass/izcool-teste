import type { Metadata } from "next";
import { AuthHeading } from "@/modules/identity";
import { INSTITUTION } from "@/shared/domain/client-terms";
import { ButtonLink } from "@/shared/ui/button-link";

export const metadata: Metadata = { title: "Link expirado" };

export default function ExpiredLinkPage() {
  return (
    <>
      <AuthHeading
        title="Este link expirou ou já foi usado"
        description="Por segurança, links enviados por e-mail valem por 30 minutos e funcionam uma única vez. Peça um novo para continuar."
      />
      <ButtonLink href="/esqueci-senha" size="lg" block>
        Pedir um novo link
      </ButtonLink>
      <ButtonLink href="/ativar" variant="secondary" size="lg" block>
        Tenho um código da {INSTITUTION.one}
      </ButtonLink>
    </>
  );
}
