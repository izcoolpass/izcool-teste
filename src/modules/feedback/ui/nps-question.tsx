"use client";

import { CircleCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { Radio, RadioGroup } from "react-aria-components";
import { cn } from "@/shared/ui/cn";
import type { FormState } from "@/shared/ui/form-status";
import { NPS_SCORES } from "../domain/nps";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D152 — "Você indicaria <loja>?" with the eleven notes 0 to 10 as ONE radio group (arrow keys move, a tap answers).
 * `question` names the group for screen readers; `action` is the page's Server Action (a module cannot import src/app).
 */
export function NpsQuestion({ notificationId, question, action }: { notificationId: string; question: string; action: Action }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answer = (score: string) =>
    start(async () => {
      setError(null);
      const data = new FormData();
      data.set("notificationId", notificationId);
      data.set("score", score);
      const result = await action(null, data);
      if (result?.success) setDone(true);
      else setError(result && !result.success ? result.error.message : "Não foi possível enviar a nota.");
    });

  if (done) {
    return (
      <p role="status" className="inline-flex items-center gap-2 text-body-md font-semibold text-approved">
        <CircleCheck aria-hidden className="size-4" />
        Obrigado pela nota
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <RadioGroup aria-label={question} orientation="horizontal" isDisabled={pending} onChange={answer} className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1.5">
          {NPS_SCORES.map((score) => (
            <Radio
              key={score}
              value={String(score)}
              aria-label={`Nota ${score}`}
              className={cn(
                "tabular grid size-11 cursor-pointer place-items-center rounded-control bg-card font-display text-label-md ring-1 ring-card-ring",
                "data-hovered:bg-subtle data-selected:bg-brand data-selected:text-brand-foreground data-disabled:cursor-wait data-disabled:opacity-60",
                "data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-focus",
              )}
            >
              {score}
            </Radio>
          ))}
        </div>
        <div className="flex justify-between text-label-sm text-muted-foreground" aria-hidden>
          <span>0 = nada provável</span>
          <span>10 = muito provável</span>
        </div>
      </RadioGroup>
      {pending ? <p className="text-label-sm text-muted-foreground">Enviando a nota...</p> : null}
      {error ? <p role="alert" className="text-label-sm text-denied">{error}</p> : null}
    </div>
  );
}
