import { Repeat, UserRound } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { homeOf, type Actor } from "@/modules/identity";
import { RailTip } from "@/shared/ui/shell/rail";
import { SignOutButton } from "@/shared/ui/shell/sign-out-button";
import { signOutAction } from "../(auth)/actions";

// In the collapsed sidebar rail (group "rail") only the icons show; the words stay as accessible names.
const linkClass = "flex min-h-11 items-center gap-2 rounded-control px-3 text-sm text-foreground no-underline hover:bg-muted lg:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0 group-data-[collapsed=true]/rail:min-h-11 group-data-[collapsed=true]/rail:justify-center group-data-[collapsed=true]/rail:px-0";
const railHidden = "group-data-[collapsed=true]/rail:sr-only";

/** Footer of the sidebar and of the mobile drawer: who is signed in, switch profile (D49), "Minha conta" (data and password), sign out. */
export function AccountMenu({ actor }: { actor: Actor }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className={`truncate px-3 pb-1 text-sm font-semibold ${railHidden}`}>{actor.fullName}</p>
      {actor.profiles.length > 1 ? (
        <RailTip label="Trocar perfil">
          <Link href="/escolher-perfil" className={linkClass}>
            <Repeat aria-hidden />
            <span className={railHidden}>Trocar perfil</span>
          </Link>
        </RailTip>
      ) : null}
      <RailTip label={`Minha conta (${actor.fullName})`}>
        <Link href={`${homeOf(actor.profile)}/conta` as Route} className={linkClass}>
          <UserRound aria-hidden />
          <span className={railHidden}>Minha conta</span>
        </Link>
      </RailTip>
      {/* D157: in support mode the banner's "Encerrar" is the only way out (signing out would be refused anyway). */}
      {actor.impersonation ? null : <SignOutButton action={signOutAction} />}
    </div>
  );
}
