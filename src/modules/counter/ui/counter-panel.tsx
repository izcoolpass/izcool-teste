import type { ReactNode } from "react";

type Tone = "brand" | "warning" | "danger";

const DISC: Record<Tone, string> = {
  brand: "bg-brand-soft text-brand-soft-foreground",
  warning: "bg-warning-bg text-warning",
  danger: "bg-denied-bg text-denied",
};

/**
 * The frame of every counter screen before a shift (PIN, store code, paused, unknown link). Mobile-first: one centred
 * column. From 1024px the explanation sits beside the work area, with bigger text, as a desktop counter expects.
 */
export function CounterPanel({ icon, tone = "brand", title, intro, aside, children }: { icon: ReactNode; tone?: Tone; title: string; intro: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full max-w-md gap-6 px-4 py-10 lg:max-w-5xl lg:grid-cols-2 lg:items-center lg:gap-12 lg:py-16">
      <div className="flex flex-col gap-3 text-center lg:text-left">
        <span aria-hidden className={`mx-auto grid size-14 shrink-0 place-items-center rounded-full lg:mx-0 lg:size-16 [&_svg]:size-7 lg:[&_svg]:size-8 ${DISC[tone]}`}>{icon}</span>
        <h1 className="text-headline-md lg:text-headline-lg">{title}</h1>
        <div className="flex flex-col gap-2 text-body-md text-muted-foreground lg:text-body-lg">{intro}</div>
        {aside ? <div className="text-left">{aside}</div> : null}
      </div>
      <div className="flex flex-col gap-5 lg:rounded-card lg:border lg:border-border lg:bg-card lg:p-8">{children}</div>
    </div>
  );
}

/** A short titled box of guidance ("Onde consigo o código?", "O que dizer ao cliente"). */
export function GuideBox({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-subtle p-4 text-body-md lg:text-body-lg">
      <h2 className="flex items-center gap-2 font-semibold [&_svg]:size-5 [&_svg]:shrink-0">
        {icon}
        {title}
      </h2>
      <div className="flex flex-col gap-2 text-foreground/90">{children}</div>
    </section>
  );
}
