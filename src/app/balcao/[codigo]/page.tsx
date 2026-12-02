import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AccessCodeForm, CounterScreen, linkPath, OfflineCounter, PinPad } from "@/modules/counter";
import { isDemoMode } from "@/shared/infrastructure/env";
import { ButtonLink } from "@/shared/ui/button-link";
import { confirmAction, enrollAction, lookupAction, startShiftAction } from "./actions";
import { offlineSnapshotAction, offlineSyncAction } from "./offline-actions";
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
  // D156: the offline leaf keeps the list fresh during a shift and, without one, wipes it and sends what is still pending.
  const offline = (live: boolean, children?: ReactNode) => (
    <OfflineCounter code={codigo} live={live} snapshotAction={offlineSnapshotAction.bind(null, codigo)} syncAction={offlineSyncAction.bind(null, codigo)}>{children}</OfflineCounter>
  );
  if (await linkAttendant(codigo)) {
    return offline(true, <CounterScreen lookupAction={lookupAction.bind(null, codigo)} confirmAction={confirmAction.bind(null, codigo)} demo={isDemoMode()} />);
  }
  const wantsCode = (await searchParams).codigo !== undefined;
  const here = linkPath(codigo);
  return offline(
    false,
    state.enrolled && !wantsCode ? (
      <PinPad
        action={startShiftAction.bind(null, codigo)}
        footer={<ButtonLink href={`${here}?codigo=1` as Route} variant="ghost">Outro atendente? Use o seu código</ButtonLink>}
      />
    ) : (
      <AccessCodeForm action={enrollAction.bind(null, codigo)} footer={state.enrolled ? <ButtonLink href={here as Route} variant="ghost">Voltar para o PIN</ButtonLink> : null} />
    ),
  );
}
