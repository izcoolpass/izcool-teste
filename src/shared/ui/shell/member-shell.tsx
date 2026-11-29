import type { ReactNode } from "react";
import { Monogram } from "../brand";
import { TabLink, type NavItem } from "./nav-link";

/**
 * Student app shell (manual § App do aluno): glass top bar (school name, notification bell, ☰ menu), a 448px
 * column, and a glass bottom tab bar with one tab per entry the caller passes (the bell stands in for Avisos).
 */
export function MemberShell({ schoolName, topRight, tabs, banner, children }: { schoolName: ReactNode; topRight: ReactNode; tabs: readonly NavItem[]; banner?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-control focus:bg-card focus:px-3 focus:py-2">
        Pular para o conteúdo
      </a>
      <header className="glass sticky top-0 z-(--z-sticky) border-b border-border pt-[env(safe-area-inset-top,0px)]">
        <div className="mx-auto flex h-14 w-full max-w-(--container-app) items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Monogram height={28} />
            <p className="truncate text-sm font-semibold">{schoolName}</p>
          </div>
          <div className="flex items-center gap-1">{topRight}</div>
        </div>
      </header>
      {banner}
      <main id="conteudo" className="mx-auto w-full max-w-(--container-app) flex-1 px-4 pt-5 pb-28">
        {children}
      </main>
      <nav aria-label="Principal" className="glass fixed inset-x-0 bottom-0 z-(--z-sticky) border-t border-border pb-[env(safe-area-inset-bottom,0px)]">
        <div className="mx-auto grid w-full max-w-(--container-app) px-1 pt-1.5 pb-2.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => (
            <TabLink key={t.href} item={t} />
          ))}
        </div>
      </nav>
    </div>
  );
}
