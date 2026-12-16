import type { ReactNode } from "react";
import { requireActor } from "@/modules/identity";
import { requireAcceptance } from "../../_shell/acceptance-gate";
import { AreaLayout } from "../../_shell/area-layout";

export default async function Layout({ children }: { children: ReactNode }) {
  await requireAcceptance("escola");
  // Cached per request: the same check the gate just ran. The kind picks the menu words (D143).
  const actor = await requireActor("escola");
  return <AreaLayout area="escola" wide clientKind={actor.profile.clientKind}>{children}</AreaLayout>;
}
