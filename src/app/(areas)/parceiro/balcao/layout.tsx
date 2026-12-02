import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { counterActor, counterDeps, currentAttendant } from "@/modules/counter";
import { requireActor, SubmitForm } from "@/modules/identity";
import { CounterNav } from "@/shared/ui/shell/counter-nav";
import { CounterShell } from "@/shared/ui/shell/counter-shell";
import { requireAcceptance } from "../../../_shell/acceptance-gate";
import { ImpersonationBanner } from "../../../_shell/impersonation-banner";
import { endShiftAction } from "./actions";

/**
 * The counter (manual § Balcão): no sidebar, a dark bar with the store, the two pages, the attendant
 * of the live shift and "Encerrar turno". It sits beside the store's panel, not inside it.
 */
export default async function CounterLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireAcceptance("parceiro");
  const actor = await requireActor("parceiro");
  const attendant = await currentAttendant(counterDeps(), counterActor(actor));
  return (
    <>
      {/* D157: the counter has its own shell, so the support-mode bar is added here. */}
      <ImpersonationBanner area="parceiro" />
      <CounterShell
        storeName={actor.profile.scopeName}
        nav={<CounterNav />}
        attendant={
          attendant ? (
            <>
              <span>{attendant.name}</span>
              <SubmitForm
                action={endShiftAction}
                label={
                  <>
                    <LogOut aria-hidden /> Encerrar turno
                  </>
                }
                variant="ghost"
                size="sm"
                block={false}
                successMessage="Turno encerrado."
              />
            </>
          ) : (
            <span className="text-inverse-foreground/75">Sem turno aberto</span>
          )
        }
      >
        {children}
      </CounterShell>
    </>
  );
}
