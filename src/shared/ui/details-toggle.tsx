import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * "Mais informações" / "Menos informações": long explanations stay behind a native <details>, so it works with the
 * keyboard and screen readers and needs no script. The content sits under a hairline in the current text color.
 */
export function DetailsToggle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <details className={cn("group", className)}>
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 font-semibold underline underline-offset-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        <span className="group-open:hidden">Mais informações</span>
        <span className="hidden group-open:inline">Menos informações</span>
      </summary>
      <div className="mt-1 flex flex-col gap-3 border-t border-current/20 pt-3 text-foreground/90">{children}</div>
    </details>
  );
}
