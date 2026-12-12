"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { DataTable, type DataTableProps } from "@/shared/ui/data-table";
import { pageOf } from "./paging";

const n = (v: number) => v.toLocaleString("pt-BR");

/** A DataTable over an in-memory list, 25 rows at a time, with "Anterior" / "Próxima" when there is more than one page. */
export function PagedTable<Row>(props: DataTableProps<Row>) {
  const [requested, setRequested] = useState(1);
  const view = pageOf(props.rows, requested);
  return (
    <div className="flex flex-col gap-2">
      <DataTable {...props} rows={view.rows} />
      {view.pageCount > 1 ? (
        <nav aria-label={`Páginas de ${props.caption.toLowerCase()}`} className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" isDisabled={view.page === 1} onPress={() => setRequested(view.page - 1)}>
            <ChevronLeft aria-hidden />
            Anterior
          </Button>
          <p aria-live="polite" className="tabular text-label-sm text-muted-foreground">
            Página {view.page} de {view.pageCount} · {n(view.from)}–{n(view.to)} de {n(props.rows.length)}
          </p>
          <Button variant="secondary" isDisabled={view.page === view.pageCount} onPress={() => setRequested(view.page + 1)}>
            Próxima
            <ChevronRight aria-hidden />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
