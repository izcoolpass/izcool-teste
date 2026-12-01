import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading, requireActor } from "@/modules/identity";
import { CodeForm } from "@/modules/mfa";
import { Alert } from "@/shared/ui/alert";
import { SignedInAs } from "../../signed-in-as";
import { recoverAppAction } from "../actions";
import { VERIFICATION_AREAS } from "../areas";

export const metadata: Metadata = { title: "Código de recuperação" };

/** D154 — lost or new phone: one recovery code removes the old app, then a new one is registered. */
export default async function AppRecoveryPage() {
  const actor = await requireActor(VERIFICATION_AREAS, { skipAdminMfa: true });
  return (
    <>
      <SignedInAs email={actor.email} />
      <AuthHeading title="Usar um código de recuperação" description="Digite um dos 10 códigos que você guardou ao ativar a verificação." />
      <Alert tone="warning" title="Isso remove o app atual">
        Depois do código, cadastre o app no celular novo logo em seguida, nesta mesma visita, e guarde os códigos novos. Os que sobraram deixam de valer.
      </Alert>
      <CodeForm action={recoverAppAction} kind="recovery" label="Código de recuperação" description="Formato XXXX-XXXX." submitLabel="Usar código" />
      <p className="text-center text-body-md text-muted-foreground">
        <Link href="/verificacao" className="font-semibold text-brand-text">
          Voltar para o código do app
        </Link>
      </p>
    </>
  );
}
