import type { Metadata } from "next";
import { ActivationForm, AuthHeading } from "@/modules/identity";
import { INSTITUTION } from "@/shared/domain/client-terms";
import { BackLink } from "@/shared/ui/navigation";
import { activationAction } from "../actions";
import { ActivationSteps } from "../activation-steps";

export const metadata: Metadata = { title: "Ativar carteirinha" };

export default function ActivatePage() {
  return (
    <>
      <BackLink href="/login">Entrar</BackLink>
      <ActivationSteps current={0} />
      <AuthHeading title="Ativar com código" description={`Use o código que a ${INSTITUTION.one} entregou, seu CPF e sua data de nascimento.`} />
      <ActivationForm action={activationAction} />
    </>
  );
}
