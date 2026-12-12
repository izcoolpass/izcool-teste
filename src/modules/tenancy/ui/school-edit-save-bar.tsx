"use client";

import { PencilLine } from "lucide-react";
import type { Route } from "next";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { cn } from "@/shared/ui/cn";
import { TextField } from "@/shared/ui/text-field";
import { EDIT_REASON_MAX, EDIT_REASON_MIN } from "../domain/school-edit";
import { changesSummary, type EditField } from "./school-edit-model";

/**
 * The one save area of the data tabs, stuck to the bottom of the screen: what changed, the reason and
 * the buttons. "Salvar alterações" opens once something changed and the reason has the minimum length.
 */
export function SchoolEditSaveBar({ changed, reason, onReason, reasonErrors, pending, doneHref, className }: {
  changed: readonly EditField[]; reason: string; onReason: (value: string) => void; reasonErrors: string[] | undefined; pending: boolean; doneHref: Route; className?: string;
}) {
  const ready = changed.length > 0 && reason.trim().length >= EDIT_REASON_MIN;
  return (
    <div className={cn("z-(--z-sticky) -mx-1 lg:sticky lg:bottom-4 flex flex-col gap-3 rounded-card bg-card p-4 shadow-md ring-1 ring-card-ring", className)}>
      <p role="status" className={cn("flex items-start gap-2 text-body-md", changed.length > 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
        <PencilLine aria-hidden className="mt-0.5 size-4 shrink-0" />
        {changesSummary(changed)}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <TextField
          name="reason" label="Motivo da alteração" className="sm:flex-1" maxLength={EDIT_REASON_MAX} value={reason} onChange={onReason} errors={reasonErrors}
          description={`Obrigatório, no mínimo ${EDIT_REASON_MIN} caracteres. Fica no histórico, com o seu nome.`}
        />
        <div className="flex flex-wrap justify-end gap-2 sm:pt-6">
          <ButtonLink href={doneHref} variant="secondary" size="lg">
            Cancelar
          </ButtonLink>
          <Button type="submit" size="lg" loading={pending} isDisabled={!ready}>
            Salvar alterações
          </Button>
        </div>
      </div>
    </div>
  );
}
