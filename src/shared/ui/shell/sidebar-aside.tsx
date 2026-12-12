"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Logo, Monogram } from "../brand";
import { Button } from "../button";
import { cn } from "../cn";
import { RailCollapsed, RailTooltip } from "./rail";
import { sidebarCookie } from "./sidebar-state";

const SIDEBAR_ID = "menu-lateral";

/**
 * lg+ sidebar: brand and the active tenant on top, the nav list in the middle (the only part that
 * scrolls, scrollbar hidden), the account footer pinned at the bottom. Collapses to a 72px icon rail;
 * the choice goes to a cookie the server reads, so the next page paints at the right width.
 */
export function SidebarAside({ initialCollapsed, identity, footer, children }: { initialCollapsed: boolean; identity: ReactNode; footer: ReactNode; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = () => {
    const next = !collapsed;
    document.cookie = sidebarCookie(next);
    setCollapsed(next);
  };
  const label = collapsed ? "Expandir menu" : "Recolher menu";
  return (
    <RailCollapsed value={collapsed}>
      <aside
        id={SIDEBAR_ID}
        aria-label="Menu lateral"
        data-collapsed={collapsed}
        className={cn("group/rail sticky top-0 hidden h-dvh flex-col overflow-hidden border-r border-border bg-subtle motion-safe:transition-[width] motion-safe:duration-200 lg:flex", collapsed ? "w-18" : "w-64")}
      >
        <div className="flex shrink-0 flex-col gap-4 px-3 pt-4 pb-4">
          <div className={cn("flex items-center gap-2", collapsed ? "flex-col" : "justify-between pl-2")}>
            {collapsed ? <Monogram height={32} /> : <Logo width={96} />}
            <RailTooltip label={label}>
              <Button variant="ghost" size="icon" aria-label={label} aria-expanded={!collapsed} aria-controls={SIDEBAR_ID} className="text-muted-foreground" onPress={toggle}>
                {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              </Button>
            </RailTooltip>
          </div>
          {collapsed ? null : identity}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{children}</div>
        <div className="shrink-0 border-t border-border bg-subtle px-3 pt-3 pb-5">{footer}</div>
      </aside>
    </RailCollapsed>
  );
}
