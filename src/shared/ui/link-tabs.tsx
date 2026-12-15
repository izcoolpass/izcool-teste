import type { Route } from "next";
import Link from "next/link";
import { cn } from "./cn";

const TAB = "relative inline-flex h-11 shrink-0 items-center px-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground no-underline outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";
const ACTIVE = "font-semibold text-foreground after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-sm after:bg-brand";

/** Same look as `Tabs`, for tabs that are links: the URL says which one is open and the server reads only its data. */
export function LinkTabs({ label, tabs, active }: { label: string; tabs: ReadonlyArray<{ id: string; label: string; href: string }>; active: string }) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href as Route} scroll={false} aria-current={t.id === active ? "page" : undefined} className={cn(TAB, t.id === active && ACTIVE)}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
