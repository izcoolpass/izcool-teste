import { ArrowRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatPercent } from "@/shared/ui/format";
import { StatCard } from "@/shared/ui/stats";

/** "Uses this month" against last month up to the same point; no arrow when last month had none by now. */
export function variationTrend(variation: number | null): { trend?: { direction: "up" | "down"; text: string }; hint: string } {
  if (variation === null) return { hint: "sem usos no mês passado até hoje para comparar" };
  if (variation === 0) return { hint: "igual ao mês passado até hoje" };
  // The sign is in the text: the arrow is hidden from screen readers.
  return { trend: { direction: variation > 0 ? "up" : "down", text: `${variation > 0 ? "+" : "−"}${formatPercent(Math.abs(variation))}` }, hint: "contra o mês passado até hoje" };
}

/** A Painel number that opens the page with the full data (the whole tile is the link). */
export function PainelTile({ href, linkText, label, value, icon, hint, trend }: { href: Route; linkText: string; label: string; value: ReactNode; icon: ReactNode; hint?: ReactNode; trend?: { direction: "up" | "down"; text: string } }) {
  return (
    <Link href={href} className="block rounded-card text-foreground no-underline transition-shadow hover:shadow-md">
      <StatCard label={label} value={value} icon={icon} trend={trend} hint={
        <>
          {hint}
          <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
            {linkText}
            <ArrowRight aria-hidden className="size-3.5" />
          </span>
        </>
      } />
    </Link>
  );
}

export function PainelSection({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-title-md">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
