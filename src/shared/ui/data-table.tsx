import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./cn";

/** A server-rendered sort link of a column header; `direction` is set only on the column the list is sorted by. */
export interface ColumnSort {
  href: string;
  direction?: "ascending" | "descending";
}

/**
 * The sort of one column for lists sorted through the URL params `ordem` / `sentido` (asc|desc):
 * clicking the current column flips the direction, another column starts ascending. The other params
 * survive, empty ones are dropped and `page` restarts at 1. Pure.
 */
export function columnSort(base: string, params: Readonly<Record<string, string>>, key: string): ColumnSort {
  const current = params.ordem === key;
  const ascending = params.sentido !== "desc";
  const next = new URLSearchParams(Object.entries(params).filter(([name, value]) => value !== "" && name !== "page"));
  next.set("ordem", key);
  next.set("sentido", current && ascending ? "desc" : "asc");
  return { href: `${base}?${next}`, ...(current ? { direction: ascending ? ("ascending" as const) : ("descending" as const) } : {}) };
}

function SortHeader({ header, sort }: { header: ReactNode; sort: ColumnSort }) {
  const Icon = sort.direction === "ascending" ? ArrowUp : sort.direction === "descending" ? ArrowDown : ArrowUpDown;
  return (
    <Link href={sort.href as Route} scroll={false} className="-mx-1 inline-flex min-h-11 items-center gap-1 rounded-control px-1 text-subtle-foreground no-underline hover:text-foreground hover:underline">
      {header}
      <Icon aria-hidden className={cn("size-3.5 shrink-0", !sort.direction && "opacity-50")} />
      <span className="sr-only">{sort.direction ? ", inverter a ordem" : ", ordenar por esta coluna"}</span>
    </Link>
  );
}

export interface Column<Row> {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Numbers and money are right-aligned and tabular (manual § Tabela). */
  align?: "left" | "right";
  /** Hide this column in the stacked mobile card (e.g. the avatar already shown in the title). */
  hideOnCard?: boolean;
  className?: string;
  /** Makes the header a sort link (see `columnSort`) with aria-sort and a direction icon. */
  sort?: ColumnSort;
}

export interface DataTableProps<Row> {
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Title of each stacked card below `sm` (usually the name cell). */
  cardTitle: (row: Row) => ReactNode;
  /** Actions column rendered last on desktop and in the card footer on mobile. */
  actions?: (row: Row) => ReactNode;
  empty?: ReactNode;
}

/**
 * Server-renderable data table. Below 600px of container width it becomes a stack of <dl> cards —
 * never horizontal scroll (manual § Tabela de dados).
 */
export function DataTable<Row>({ caption, columns, rows, rowKey, cardTitle, actions, empty }: DataTableProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    // overflow-x-auto: a wide table scrolls inside its own frame instead of clipping its last column; the page never scrolls sideways.
    <div className="@container overflow-x-auto rounded-card bg-card shadow-sm ring-1 ring-card-ring">
      <table className="hidden w-full border-collapse text-sm @[600px]:table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" aria-sort={c.sort?.direction} className={cn("whitespace-nowrap bg-subtle px-4 py-2.5 text-left text-xs font-semibold text-subtle-foreground", c.sort && "py-0", c.align === "right" && "text-right")}>
                {c.sort ? <SortHeader header={c.header} sort={c.sort} /> : c.header}
              </th>
            ))}
            {actions ? (
              <th scope="col" className="bg-subtle px-4 py-2.5">
                <span className="sr-only">Ações</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="hover:bg-subtle">
              {columns.map((c) => (
                <td key={c.key} className={cn("h-13 border-t border-border px-4 py-2 align-middle [&_.tabular]:whitespace-nowrap", c.align === "right" && "tabular text-right whitespace-nowrap", c.className)}>
                  {c.cell(row)}
                </td>
              ))}
              {actions ? <td className="w-px border-t border-border px-2 text-right whitespace-nowrap">{actions(row)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>

      <ul aria-label={caption} className="flex flex-col gap-3 p-3 @[600px]:hidden">
        {rows.map((row) => (
          <li key={rowKey(row)} className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-sm ring-1 ring-card-ring">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 font-semibold">{cardTitle(row)}</div>
              {actions ? actions(row) : null}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {columns
                .filter((c) => !c.hideOnCard)
                .map((c) => (
                  <div key={c.key} className="contents">
                    <dt className="text-muted-foreground">{c.header}</dt>
                    <dd className={cn("text-right", c.align === "right" && "tabular")}>{c.cell(row)}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
