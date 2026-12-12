import type { ReactNode } from "react";
import { cn } from "../cn";
import { Monogram } from "../brand";
import { MobileMenu, PanelTabBar } from "./mobile-nav";
import { SidebarLink, type NavGroup } from "./nav-link";
import { SidebarAside } from "./sidebar-aside";

export type { NavGroup } from "./nav-link";

/** Sidebar top: who the panel is about (the tenant, title-sized) and as what (the active profile). */
function SidebarIdentity({ tenantName, roleName }: { tenantName: ReactNode; roleName?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-control bg-card px-3 py-2.5 ring-1 ring-card-ring">
      <div className="truncate text-title-md">{tenantName}</div>
      {roleName ? <div className="truncate text-label-sm text-subtle-foreground">{roleName}</div> : null}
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
 * lg+: sidebar on bg-subtle (256px, or a 72px icon rail when collapsed), no top bar, content max 1024px (manual § Painéis).
 * Below lg: glass top bar with ☰ (full menu in a drawer) and a bottom tab bar with the area's
 * first four pages — the order of NAV_BY_AREA is the order of importance (D85).
 */
export function PanelShell({ tenantName, roleName, groups, footer, banner, menuMark, topRight, wide = false, collapsed = false, children }: { tenantName: ReactNode; /** The active profile ("Coordenação", "Loja parceira"), under the tenant name. */ roleName?: ReactNode; groups: readonly NavGroup[]; footer: ReactNode; banner?: ReactNode; /** Total of waiting work, on the ☰ button. */ menuMark?: ReactNode; /** Beside the ☰ in the mobile top bar (the notification bell). */ topRight?: ReactNode; /** Wider content column (data tables). */ wide?: boolean; /** The sidebar starts as an icon rail (cookie read by the caller). */ collapsed?: boolean; children: ReactNode }) {
  const items = groups.flatMap((g) => g.items);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[auto_minmax(0,1fr)]">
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
      <SidebarAside initialCollapsed={collapsed} identity={<SidebarIdentity tenantName={tenantName} roleName={roleName} />} footer={footer}>
        <nav aria-label="Principal" className="flex flex-col gap-4">
          {groups.map((group, i) => (
            <div key={group.title ?? i} className="flex flex-col gap-0.5">
              {group.title ? <p className="px-3 pb-1 text-xs font-semibold text-subtle-foreground group-data-[collapsed=true]/rail:sr-only">{group.title}</p> : null}
              {group.items.map((item) => (
                <SidebarLink key={item.href} item={item} />
              ))}
            </div>
          ))}
        </nav>
      </SidebarAside>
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
