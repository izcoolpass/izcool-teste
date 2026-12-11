import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AccessCodeForm, CounterScreen, LinkClosedScreen, linkScreen, OfflineCounter, PinPad } from "@/modules/counter";
import { isDemoMode } from "@/shared/infrastructure/env";
import { confirmAction, enrollAction, lookupAction, startShiftAction } from "./actions";
import { offlineSnapshotAction, offlineSyncAction } from "./offline-actions";
import { linkAttendant, linkSession } from "./session";

export const metadata: Metadata = { title: "Balcão" };

/**
 * D139/D159 — the link's screens: a link that does not open (paused store, rotated or unknown link), a live shift
 * (the counter), a device released for the store (the PIN pad: every attendant types their own PIN), and a device
 * that must be released (the store code, with the reason when it was disconnected or expired).
 */
export default async function LinkCounterPage({ params }: PageProps<"/balcao/[codigo]">) {
  const { codigo } = await params;
  const { state, closed } = await linkSession(codigo);
  const screen = linkScreen(closed, state?.device ?? null);
  if (screen.kind === "closed") return <LinkClosedScreen refusal={screen.refusal} />;
  // D156: the offline leaf keeps the list fresh during a shift and, without one, wipes it and sends what is still pending.
  const offline = (live: boolean, children?: ReactNode) => (
    <OfflineCounter code={codigo} live={live} snapshotAction={offlineSnapshotAction.bind(null, codigo)} syncAction={offlineSyncAction.bind(null, codigo)}>{children}</OfflineCounter>
  );
  if (await linkAttendant(codigo)) {
    return offline(true, <CounterScreen lookupAction={lookupAction.bind(null, codigo)} confirmAction={confirmAction.bind(null, codigo)} demo={isDemoMode()} />);
  }
  return offline(
    false,
    screen.kind === "pin" ? <PinPad action={startShiftAction.bind(null, codigo)} /> : <AccessCodeForm action={enrollAction.bind(null, codigo)} notice={screen.notice} />,
  );
}
