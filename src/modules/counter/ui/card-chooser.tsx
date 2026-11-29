import { ChevronRight } from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { formatDate } from "@/shared/ui/format";
import type { LookupCardView } from "../application/counter";
import { chooserOrder, usableOffers, withPendency } from "../domain/card-choice";

const plural = (n: number) => (n === 1 ? "1 benefício vale hoje" : `${n} benefícios valem hoje`);

/** D140 — one CPF, more than one card: the attendant picks the school the student wants to use. No server call. */
export function CardChooser({ cards, onPick, onBack }: { cards: readonly LookupCardView[]; onPick: (card: LookupCardView) => void; onBack: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <div>
        <h1 className="text-headline-md">Escolha a carteirinha</h1>
        <p className="mt-1 text-body-md text-muted-foreground">Esta pessoa tem mais de uma carteirinha. Pergunte de qual instituição é o uso.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {chooserOrder(cards).map((c) => (
          <li key={c.memberId}>
            <button type="button" onClick={() => onPick(c)} className="flex min-h-16 w-full items-center gap-3 rounded-sheet bg-card p-4 text-left ring-1 ring-border focus-visible:outline-2 focus-visible:outline-focus">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-title-md text-foreground">{c.schoolName}</span>
                <span className="block truncate text-body-md text-muted-foreground">{c.name}{c.validUntil ? ` · válida até ${formatDate(c.validUntil, "UTC")}` : ""}</span>
                <span className="mt-2 block">
                  {withPendency(c) ? <Badge tone="warning">{c.courtesy ? "Com pendência · cortesia possível" : "Com pendência"}</Badge> : <Badge tone={usableOffers(c) > 0 ? "success" : "neutral"}>{plural(usableOffers(c))}</Badge>}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-subtle-foreground" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="secondary" size="lg" block onPress={onBack}>Nova consulta</Button>
    </div>
  );
}
