import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/** One collapsible block of the import review (native <details>: keyboard and screen readers, no script). */
export function ImportSection({ title, count, description, defaultOpen = false, children }: { title: string; count: number; description?: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group rounded-card bg-card p-4 shadow-sm ring-1 ring-card-ring">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-body-md font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180" />
        <span>
          {title} <span className="tabular text-muted-foreground">({count.toLocaleString("pt-BR")})</span>
        </span>
      </summary>
      <div className="mt-3 flex flex-col gap-2">
        {description ? <p className="text-body-md text-muted-foreground">{description}</p> : null}
        {children}
      </div>
    </details>
  );
}
