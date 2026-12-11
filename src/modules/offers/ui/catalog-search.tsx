"use client";

import { Search } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { nextFilterSearch } from "@/shared/ui/filter-bar";

const TYPING_DELAY_MS = 350;

/**
 * The catalog's search box. Typing filters by itself (debounced soft navigation: the box keeps focus and
 * the chosen category stays in the URL); without JavaScript it is a plain GET form with a "Buscar" button.
 */
export function CatalogSearch({ q, category }: { q: string; category: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(text: string) {
    clearTimeout(timer.current);
    startTransition(() => {
      const search = nextFilterSearch(window.location.search, { q: text.trim() });
      router.replace((search ? `${pathname}?${search}` : pathname) as Route, { scroll: false });
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    apply(query);
  }

  return (
    <form method="get" role="search" onSubmit={onSubmit} aria-busy={pending || undefined} className="flex gap-2">
      {category ? <input type="hidden" name="categoria" value={category} /> : null}
      <label className="relative flex-1">
        <span className="sr-only">Buscar loja ou benefício</span>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
        <input
          name="q"
          type="search"
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => apply(value), TYPING_DELAY_MS);
          }}
          maxLength={60}
          placeholder="Buscar loja ou benefício"
          className="h-11 w-full rounded-control border border-border bg-card pr-3 pl-10 text-[15px] outline-none focus:border-focus"
        />
      </label>
      <button type="submit" className="min-h-11 rounded-control bg-brand px-4 text-label-md font-semibold text-white">
        Buscar
      </button>
    </form>
  );
}
