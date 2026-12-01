import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { AuthHeading, homeOf, requireActor, sessionState } from "@/modules/identity";
import { EnrollFlow, hasVerifiedFactor, MfaGuide, mfaDeps, safeAppNext } from "@/modules/mfa";
import { SignedInAs } from "../../signed-in-as";
import { confirmAppEnrollmentAction, startAppEnrollmentAction } from "../actions";
import { VERIFICATION_AREAS } from "../areas";

export const metadata: Metadata = { title: "Ativar verificação em duas etapas" };

/**
 * D154 — turning the optional second step on: first the guide (how it works, which free app to install), then
 * the same three steps as the super admin (QR code, first code, ten recovery codes). Like D120, the page keeps
 * rendering the same `EnrollFlow` after the first code, or the recovery codes held in its state would vanish.
 */
export default async function AppEnrollPage({ searchParams }: PageProps<"/verificacao/ativar">) {
  const params = await searchParams;
  const actor = await requireActor(VERIFICATION_AREAS, { skipAdminMfa: true });
  const next = safeAppNext(typeof params.next === "string" ? params.next : null, `${homeOf(actor.profile)}/conta`);
  const active = await hasVerifiedFactor(mfaDeps());
  const state = await sessionState();
  const secondStepDone = state.kind === "active" && state.claims.aal === "aal2";
  if (active && !secondStepDone) redirect(`/verificacao?next=${encodeURIComponent(next)}` as Route);

  return (
    <>
      <SignedInAs email={actor.email} />
      <AuthHeading title="Verificação em duas etapas" description="Uma proteção a mais para a sua conta: além da senha, um código do seu celular a cada login." />
      <EnrollFlow start={startAppEnrollmentAction} confirm={confirmAppEnrollmentAction} doneHref={next} alreadyActive={active} intro={<MfaGuide />} />
    </>
  );
}
