import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./cn";
import { RefreshButton } from "./refresh-button";

/** "← Nome da página" — never "Voltar" (manual § Navegação). */
export function BackLink({ href, children }: { href: Route; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-9 items-center gap-1.5 pointer-coarse:min-h-11 text-sm font-medium text-brand-text no-underline hover:underline">
      <ArrowLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}

/** Page title block: one <h1> per route; headline-md on mobile, headline-lg from sm. `refresh` adds the "Atualizar" button (pages that other people change while this one is open). */
export function PageHeader({ title, description, eyebrow, back, actions, refresh }: { title: string; description?: ReactNode; eyebrow?: string; back?: ReactNode; actions?: ReactNode; refresh?: boolean }) {
  return (
    <header className="flex flex-col gap-3">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          {eyebrow ? <p className="text-xs font-semibold text-brand-text">{eyebrow}</p> : null}
          <h1 className="text-headline-md sm:text-headline-lg">{title}</h1>
          {description ? <p className="max-w-[64ch] text-body-lg text-muted-foreground">{description}</p> : null}
        </div>
        {actions || refresh ? (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {refresh ? <RefreshButton /> : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}

/** "registros" → "registro", "cadastros" → "cadastro", "resultados" → "resultado". */
function singular(noun: string): string {
  return noun.endsWith("s") ? noun.slice(0, -1) : noun;
}

/** Result count (always shown, announced politely when filters change) plus numbered pagination with prev/next when there is more than one page; `hrefFor` keeps filters in the query string. */
export function Pagination({ page, pageCount, total, hrefFor, noun = "registros", nounOne }: { page: number; pageCount: number; total: number; hrefFor: (page: number) => Route; noun?: string; nounOne?: string }) {
  const count = (
    <p role="status" className="tabular">
      {total.toLocaleString("pt-BR")} {total === 1 ? (nounOne ?? singular(noun)) : noun}
    </p>
  );
  if (pageCount <= 1) return <div className="mt-4 text-sm text-muted-foreground">{count}</div>;
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p === 1 || p === pageCount || Math.abs(p - page) <= 1);
  const cell = "tabular inline-grid h-9 min-w-9 place-items-center pointer-coarse:h-11 pointer-coarse:min-w-11 rounded-control px-2 text-foreground no-underline";
  return (
    <nav aria-label="Paginação" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      {count}
      <div className="flex items-center gap-1">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={cn(cell, "hover:bg-subtle")} aria-label="Página anterior">
            <ChevronLeft aria-hidden className="size-4" />
          </Link>
        ) : null}
        {pages.map((p, i) => (
          <span key={p} className="contents">
            {i > 0 && p - (pages[i - 1] ?? p) > 1 ? <span aria-hidden className="px-1">…</span> : null}
            <Link href={hrefFor(p)} aria-current={p === page ? "page" : undefined} className={cn(cell, p === page ? "bg-brand-soft font-semibold text-brand-soft-foreground" : "hover:bg-subtle")}>
              {p}
            </Link>
          </span>
        ))}
        {page < pageCount ? (
          <Link href={hrefFor(page + 1)} className={cn(cell, "hover:bg-subtle")} aria-label="Próxima página">
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
