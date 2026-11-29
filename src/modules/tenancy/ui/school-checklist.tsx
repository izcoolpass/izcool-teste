import { Circle, CircleCheck } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { ProgressBar } from "@/shared/ui/feedback";
import type { ClientTerms } from "@/shared/domain/client-terms";
import type { SchoolOnboarding } from "../domain/school-onboarding";

/** The school's first steps (same shape as the store's). Onboarding only: once all are done it disappears. */
export function SchoolChecklist({ onboarding, terms: t }: { onboarding: SchoolOnboarding; terms: ClientTerms }) {
  const { steps, doneCount, next, complete } = onboarding;
  if (complete) return null;
  const waiting = next ? "" : ` O que falta é com ${t.theAdmin}.`;
  return (
    <Card aria-labelledby="primeiros-passos">
      <CardHeader id="primeiros-passos" title={`Primeiros passos da ${t.org}`} description={`${doneCount} de ${steps.length} passos feitos.${waiting}`} />
      <ProgressBar label="Passos feitos" value={doneCount} max={steps.length} />
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            {step.done ? <CircleCheck aria-hidden className="size-5 shrink-0 text-approved" /> : <Circle aria-hidden className="size-5 shrink-0 text-subtle-foreground" />}
            <div className="min-w-48 flex-1">
              <Link href={step.href as Route} className={step.done ? "text-body-md text-muted-foreground no-underline hover:underline" : "text-body-md font-semibold no-underline hover:underline"}>
                {step.label}
                <span className="sr-only">{step.done ? " (feito)" : " (pendente)"}</span>
              </Link>
              {step.done ? null : <p className="text-body-md text-muted-foreground">{step.hint}</p>}
            </div>
            {step.id === next?.id ? <ButtonLink href={step.href as Route} size="sm">Fazer agora</ButtonLink> : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
