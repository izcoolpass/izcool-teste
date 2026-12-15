import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";
import { DetailsToggle } from "./details-toggle";

export type AlertTone = "info" | "success" | "warning" | "danger" | "neutral";

const TONE: Record<AlertTone, string> = {
  info: "bg-brand-soft text-brand-soft-foreground border-brand/30",
  success: "bg-approved-bg text-approved border-approved-fill/40",
  warning: "bg-warning-bg text-warning border-orange-400/50",
  danger: "bg-denied-bg text-denied border-red-500/60",
  neutral: "bg-subtle text-subtle-foreground border-border",
};

const ICON: Record<AlertTone, ReactNode> = {
  info: <Info aria-hidden />,
  success: <CircleCheck aria-hidden />,
  warning: <TriangleAlert aria-hidden />,
  danger: <CircleAlert aria-hidden />,
  neutral: <Info aria-hidden />,
};

/**
 * Inline alert (manual § Alerta): the bold title states the fact, the body says what to do,
 * at most one action. Danger interrupts screen readers; the rest are polite.
 */
export function Alert({ tone = "info", title, children, details, action, className }: { tone?: AlertTone; title: ReactNode; children?: ReactNode; /** Long explanation: hidden behind "Mais informações" / "Menos informações" (native <details>, keyboard and screen reader friendly). */ details?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-card border p-4 text-body-md [&>svg]:mt-px [&>svg]:size-5 [&>svg]:shrink-0", TONE[tone], className)}>
      {ICON[tone]}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold">{title}</p>
        {children ? <div className="text-foreground/90 [&_a]:font-semibold">{children}</div> : null}
        {details ? <DetailsToggle>{details}</DetailsToggle> : null}
        {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
