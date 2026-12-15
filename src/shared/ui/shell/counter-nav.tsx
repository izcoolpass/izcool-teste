"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CountBubble } from "../badge";
import { cn } from "../cn";

export interface CounterNavItem {
  href: string;
  label: string;
  exact: boolean;
}

const ITEMS: readonly CounterNavItem[] = [
  { href: "/parceiro/balcao", label: "Validar", exact: true },
  { href: "/parceiro/balcao/registros", label: "Registros", exact: false },
  { href: "/parceiro/balcao/parcerias", label: "Parcerias", exact: false },
  { href: "/parceiro", label: "Painel", exact: true },
];

/** The counter's pills (Validar, Registros, Parcerias) and the way back to the store's panel; the attendant's link (D139) passes its own pills, with no way into the panel. */
export function CounterNav({ items = ITEMS, news = 0 }: { items?: readonly CounterNavItem[]; /** D166 — changes the attendant has not seen, shown on Parcerias. */ news?: number }) {
  const pathname = usePathname();
  return (
    <>
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href as Route}
            aria-current={active ? "page" : undefined}
            className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-body-md whitespace-nowrap no-underline sm:px-3 sm:text-body-lg", active ? "bg-inverse-foreground/15 font-semibold text-inverse-foreground" : "text-inverse-foreground/75 hover:text-inverse-foreground")}
          >
            {item.label}
            {item.href.endsWith("/parcerias") ? <CountBubble count={news} label={news === 1 ? "mudança nova" : "mudanças novas"} /> : null}
          </Link>
        );
      })}
    </>
  );
}
