import { Repeat, UserRound } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { homeOf, SubmitForm, type Actor } from "@/modules/identity";
import { signOutAction } from "../(auth)/actions";

/** Footer of the sidebar and of the mobile drawer: who is signed in, switch profile (D49), "Minha conta" (data and password), sign out. */
export function AccountMenu({ actor }: { actor: Actor }) {
  const linkClass = "flex min-h-11 items-center gap-2 rounded-control px-3 text-sm text-foreground no-underline hover:bg-muted lg:min-h-9 [&_svg]:size-4";
  return (
    <div className="flex flex-col gap-0.5">
      <p className="truncate px-3 pb-1 text-sm font-semibold">{actor.fullName}</p>
      {actor.profiles.length > 1 ? (
        <Link href="/escolher-perfil" className={linkClass}>
          <Repeat aria-hidden />
          Trocar perfil
        </Link>
      ) : null}
      <Link href={`${homeOf(actor.profile)}/conta` as Route} className={linkClass}>
        <UserRound aria-hidden />
        Minha conta
      </Link>
      {/* D157: in support mode the banner's "Encerrar" is the only way out (signing out would be refused anyway). */}
      {actor.impersonation ? null : <SubmitForm action={signOutAction} label="Sair" variant="ghost" size="sm" block />}
    </div>
  );
}
