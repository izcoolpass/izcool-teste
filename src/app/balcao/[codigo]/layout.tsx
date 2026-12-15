import { LogOut } from "lucide-react";
import type { Metadata } from "next";
import { linkPath } from "@/modules/counter";
import { SubmitForm } from "@/modules/identity";
import { CounterNav } from "@/shared/ui/shell/counter-nav";
import { CounterShell } from "@/shared/ui/shell/counter-shell";
import { endShiftAction } from "./actions";
import { linkAttendant, linkOfferBoard, linkSession } from "./session";

/** D139 — the link is private to the store: never indexed, never sent as a referrer. */
export const metadata: Metadata = { title: "Balcão", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The attendant's counter (D139): the same shell as the owner's counter, with the store and the
 * attendant of the live shift, and NO way into the store's panel (no account exists here).
 */
export default async function LinkCounterLayout({ children, params }: LayoutProps<"/balcao/[codigo]">) {
  const { codigo } = await params;
  const { state, closed } = await linkSession(codigo);
  // D159: a link that does not open still gets the shell; the page explains why (paused store, rotated link).
  const attendant = state ? await linkAttendant(codigo) : null;
  const news = attendant ? ((await linkOfferBoard(codigo))?.unseen ?? 0) : 0;
  const base = linkPath(codigo);
  return (
    <CounterShell
      storeName={state?.link.storeName ?? (closed?.reason === "store_paused" ? closed.storeName : "Balcão")}
      nav={attendant ? <CounterNav items={[{ href: base, label: "Validar", exact: true }, { href: `${base}/registros`, label: "Registros", exact: false }, { href: `${base}/parcerias`, label: "Parcerias", exact: false }]} news={news} /> : null}
      attendant={
        attendant ? (
          <>
            <span>{attendant.name}</span>
            <SubmitForm action={endShiftAction.bind(null, codigo)} label={<><LogOut aria-hidden /> Encerrar turno</>} variant="ghost" size="sm" block={false} successMessage="Turno encerrado." />
          </>
        ) : state ? (
          <span className="text-inverse-foreground/75">Sem turno aberto</span>
        ) : null
      }
    >
      {children}
    </CounterShell>
  );
}
