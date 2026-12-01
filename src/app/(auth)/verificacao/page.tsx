import type { Metadata, Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthHeading, homeOf, requireActor, sessionState } from "@/modules/identity";
import { CodeForm, hasVerifiedFactor, mfaDeps, safeAppNext } from "@/modules/mfa";
import { SignedInAs } from "../signed-in-as";
import { verifyAppChallengeAction } from "./actions";
import { VERIFICATION_AREAS } from "./areas";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

/** D154 — login step 2 for an account that turned the second step on. Opens at aal1; without an app yet, goes to enrollment. */
export default async function AppVerificationPage({ searchParams }: PageProps<"/verificacao">) {
  const params = await searchParams;
  const actor = await requireActor(VERIFICATION_AREAS, { skipAdminMfa: true });
  const next = safeAppNext(typeof params.next === "string" ? params.next : null, homeOf(actor.profile));
  const state = await sessionState();
  if (state.kind === "active" && state.claims.aal === "aal2") redirect(next as Route);

  if (!(await hasVerifiedFactor(mfaDeps()))) redirect(`/verificacao/ativar?next=${encodeURIComponent(next)}` as Route);

  return (
    <>
      <SignedInAs email={actor.email} />
      <AuthHeading title="Verificação em duas etapas" description="Digite o código de 6 dígitos que aparece no app autenticador do seu celular." />
      <CodeForm action={verifyAppChallengeAction} label="Código do app" submitLabel="Verificar" hidden={{ next }} />
      <p className="text-center text-body-md text-muted-foreground">
        Perdeu ou trocou de celular?{" "}
        <Link href="/verificacao/recuperar" className="font-semibold text-brand-text">
          Usar um código de recuperação
        </Link>
      </p>
    </>
  );
}
