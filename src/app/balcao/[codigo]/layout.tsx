import { LogOut } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { linkPath } from "@/modules/counter";
import { SubmitForm } from "@/modules/identity";
import { CounterNav } from "@/shared/ui/shell/counter-nav";
import { CounterShell } from "@/shared/ui/shell/counter-shell";
import { endShiftAction } from "./actions";
import { linkAttendant, linkSession } from "./session";

/** D139 — the link is private to the store: never indexed, never sent as a referrer. */
export const metadata: Metadata = { title: "Balcão", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The attendant's counter (D139): the same shell as the owner's counter, with the store and the
 * attendant of the live shift, and NO way into the store's panel (no account exists here).
 */
export default async function LinkCounterLayout({ children, params }: LayoutProps<"/balcao/[codigo]">) {
  const { codigo } = await params;
  const { state } = await linkSession(codigo);
  if (!state) notFound();
  const attendant = await linkAttendant(codigo);
  const base = linkPath(codigo);
  return (
    <CounterShell
      storeName={state.link.storeName}
      nav={attendant ? <CounterNav items={[{ href: base, label: "Validar", exact: true }, { href: `${base}/registros`, label: "Registros", exact: false }]} /> : null}
      attendant={
        attendant ? (
          <>
            <span>{attendant.name}</span>
            <SubmitForm action={endShiftAction.bind(null, codigo)} label={<><LogOut aria-hidden /> Encerrar turno</>} variant="ghost" size="sm" block={false} successMessage="Turno encerrado." />
          </>
        ) : (
          <span className="text-inverse-foreground/75">Sem turno aberto</span>
        )
      }
    >
      {children}
    </CounterShell>
  );
}
