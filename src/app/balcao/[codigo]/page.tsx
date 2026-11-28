import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { AccessCodeForm, CounterScreen, linkPath, PinPad } from "@/modules/counter";
import { isDemoMode } from "@/shared/infrastructure/env";
import { ButtonLink } from "@/shared/ui/button-link";
import { confirmAction, enrollAction, lookupAction, startShiftAction } from "./actions";
import { linkAttendant, linkSession } from "./session";

export const metadata: Metadata = { title: "Balcão" };

/**
 * D139 — three states: a live shift (the counter), a released device without a shift (the PIN pad, with
 * "Outro atendente? Use o seu código"), and an unknown device (the personal code).
 */
export default async function LinkCounterPage({ params, searchParams }: PageProps<"/balcao/[codigo]">) {
  const { codigo } = await params;
  const { state } = await linkSession(codigo);
  if (!state) notFound();
  if (await linkAttendant(codigo)) {
    return <CounterScreen lookupAction={lookupAction.bind(null, codigo)} confirmAction={confirmAction.bind(null, codigo)} demo={isDemoMode()} />;
  }
  const wantsCode = (await searchParams).codigo !== undefined;
  const here = linkPath(codigo);
  if (state.enrolled && !wantsCode) {
    return (
      <PinPad
        action={startShiftAction.bind(null, codigo)}
        footer={<ButtonLink href={`${here}?codigo=1` as Route} variant="ghost">Outro atendente? Use o seu código</ButtonLink>}
      />
    );
  }
  return <AccessCodeForm action={enrollAction.bind(null, codigo)} footer={state.enrolled ? <ButtonLink href={here as Route} variant="ghost">Voltar para o PIN</ButtonLink> : null} />;
}
