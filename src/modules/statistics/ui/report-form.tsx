import { FileDown } from "lucide-react";
import { buttonVariants } from "@/shared/ui/button-variants";
import { cn } from "@/shared/ui/cn";

/**
 * D153: "Baixar relatório do mês" as a plain GET form (no script needed): the month select and a button that
 * opens the PDF route of the area. `months` come from `reportMonthOptions` (last 12 complete months plus the current one).
 */
export function ReportForm({ action, months }: { action: string; months: readonly { value: string; label: string }[] }) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-3" aria-label="Relatório mensal em PDF">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="report-month" className="text-sm font-medium leading-[18px]">Mês do relatório</label>
        <select
          id="report-month"
          name="mes"
          defaultValue={months[0]?.value}
          className="h-11 min-w-48 rounded-control border border-border bg-card px-3 text-base text-foreground outline-none focus:border-focus"
        >
          {months.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </div>
      <button type="submit" className={cn(buttonVariants({ variant: "outline", size: "md" }))}>
        <FileDown aria-hidden />
        Baixar relatório do mês
      </button>
    </form>
  );
}
