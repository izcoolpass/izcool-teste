import Image from "next/image";
import { cn } from "@/shared/ui/cn";
import type { LinkTarget, SitePage } from "../domain/links";
import { resolveTarget } from "../domain/links";
import { A, linkContext } from "./links";
import { MobileMenu, type MenuItem } from "./mobile-menu";
import { Pill } from "./parts";

export const NAV: readonly { label: string; page: SitePage }[] = [
  { label: "Para instituições", page: "/escolas" },
  { label: "Para lojas", page: "/lojas" },
  { label: "Para alunos", page: "/alunos" },
  { label: "Segurança", page: "/seguranca" },
];

async function item(label: string, target: LinkTarget): Promise<MenuItem> {
  return { label, ...resolveTarget(target, await linkContext()) };
}

/** The site header, drawn over the cobalt hero. `active` marks the current page with a mint dot. */
export async function SiteHeader({ active }: { active?: SitePage }) {
  const items = await Promise.all(NAV.map((n) => item(n.label, `site:${n.page}`)));
  const [home, demo, login, contact] = await Promise.all([item("Início", "site:/"), item("Ver demonstração", "demo"), item("Entrar", "app:/login"), item("Quero na minha escola ou empresa", "site:/contato")]);
  return (
    <div className="relative z-10 mx-auto flex h-18 w-full max-w-(--container-site) items-center justify-between px-5 md:h-24 md:px-12">
      <A to="site:/" className="inline-flex min-h-11 items-center" aria-current={active === "/" ? "page" : undefined}>
        <Image src="/brand/izcool-pass-logo-branco.svg" alt="Izcool pass, página inicial" width={148} height={69} priority className="h-auto w-29 md:w-37" />
      </A>
      <nav aria-label="Principal" className="hidden items-center gap-9 md:flex">
        {NAV.map((n) => (
          <A key={n.page} to={`site:${n.page}`} aria-current={active === n.page ? "page" : undefined} className={cn("flex min-h-11 flex-col items-center justify-center gap-1.5 text-base text-white no-underline", active === n.page ? "font-bold" : "font-medium")}>
            {n.label}
            <span aria-hidden className={cn("size-1.5 rounded-full", active === n.page ? "bg-mint" : "bg-transparent")} />
          </A>
        ))}
      </nav>
      <div className="hidden items-center gap-3 md:flex">
        <Pill to="demo" kind="ghost" size="sm">Ver demonstração</Pill>
        <Pill to="app:/login" kind="white" size="sm">Entrar</Pill>
      </div>
      <MobileMenu items={items} home={home} demo={demo} login={login} contact={contact} />
    </div>
  );
}
