import type { ReactNode } from "react";
import { cn } from "../cn";
import { Logo, Monogram } from "../brand";
import { MobileMenu, PanelTabBar } from "./mobile-nav";
import { SidebarLink, type NavGroup } from "./nav-link";

export type { NavGroup } from "./nav-link";

/** Sidebar: the official logo (112 px) with the tenant name under it. */
function SidebarBrand({ tenantName }: { tenantName: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Logo width={112} />
      <span className="truncate text-xs font-medium text-subtle-foreground">{tenantName}</span>
    </div>
  );
}

/** Mobile top bar: the monogram and the tenant name. */
function TopBarBrand({ tenantName }: { tenantName: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Monogram height={28} />
      <span className="truncate text-sm font-semibold">{tenantName}</span>
    </div>
  );
}

/**
 * Back-office shell (admin, network, school, partner owner).
 * lg+: 256px sidebar on bg-subtle, no top bar, content max 1024px (manual § Painéis).
 * Below lg: glass top bar with ☰ (full menu in a drawer) and a bottom tab bar with the area's
 * first four pages — the order of NAV_BY_AREA is the order of importance (D85).
 */
export function PanelShell({ tenantName, groups, footer, banner, menuMark, topRight, wide = false, children }: { tenantName: ReactNode; groups: readonly NavGroup[]; footer: ReactNode; banner?: ReactNode; /** Total of waiting work, on the ☰ button. */ menuMark?: ReactNode; /** Beside the ☰ in the mobile top bar (the notification bell). */ topRight?: ReactNode; /** Wider content column (data tables). */ wide?: boolean; children: ReactNode }) {
  const items = groups.flatMap((g) => g.items);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-control focus:bg-card focus:px-3 focus:py-2">
        Pular para o conteúdo
      </a>
      <header className="glass sticky top-0 z-(--z-sticky) flex h-14 items-center justify-between gap-2 border-b border-border pr-2 pl-4 pt-[env(safe-area-inset-top,0px)] lg:hidden">
        <TopBarBrand tenantName={tenantName} />
        <div className="flex items-center">
          {topRight}
          <MobileMenu title={tenantName} groups={groups} footer={footer} mark={menuMark} />
        </div>
      </header>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-border bg-subtle px-3 pt-5 pb-8 lg:flex">
        <div className="px-2 py-1">
          <SidebarBrand tenantName={tenantName} />
        </div>
        <nav aria-label="Principal" className="flex flex-col gap-4">
          {groups.map((group, i) => (
            <div key={group.title ?? i} className="flex flex-col gap-0.5">
              {group.title ? <p className="px-3 pb-1 text-xs font-semibold text-subtle-foreground">{group.title}</p> : null}
              {group.items.map((item) => (
                <SidebarLink key={item.href} item={item} />
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto border-t border-border pt-3">{footer}</div>
      </aside>
      <div className="min-w-0">
        {banner}
        <main id="conteudo" className={cn("mx-auto w-full px-4 pt-6 pb-28 sm:px-8 lg:pt-10 lg:pb-24", wide ? "max-w-(--container-wide)" : "max-w-(--container-content)")}>
          {children}
        </main>
      </div>
      <PanelTabBar items={items} />
    </div>
  );
}
