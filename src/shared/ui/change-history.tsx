import { History } from "lucide-react";
import type { ChangeEntry } from "@/shared/domain/change-history";
import { Card, CardHeader } from "./card";
import { formatDate, formatTime } from "./format";

/** D133 — "Alterações": who changed this record, when, what (old → new) and why. */
export function ChangeHistoryCard({ id = "alteracoes", entries, empty, title = "Alterações", description = "As últimas 20 mudanças, da mais recente para a mais antiga." }: { id?: string; entries: readonly ChangeEntry[]; empty: string; title?: string; description?: string }) {
  return (
    <Card aria-labelledby={id}>
      <CardHeader id={id} title={title} description={description} />
      {entries.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 text-body-md text-muted-foreground">
          <History aria-hidden className="size-4" />
          {empty}
        </p>
      ) : (
        <ol className="mt-4 flex flex-col divide-y divide-border">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <p className="text-body-md">
                <span className="font-semibold">{e.title}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatDate(e.at)} {formatTime(e.at)} · {e.author}
                </span>
              </p>
              {e.changes.length > 0 ? (
                <ul className="flex flex-col gap-1 text-body-md">
                  {e.changes.map((c) => (
                    <li key={c.label}>
                      <span className="text-muted-foreground">{c.label}: </span>
                      {c.before === null ? (
                        <span className="font-semibold">{c.after}</span>
                      ) : (
                        <>
                          <span className="text-muted-foreground line-through">{c.before}</span>
                          <span aria-hidden> → </span>
                          <span className="sr-only"> para </span>
                          <span className="font-semibold">{c.after}</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
              {e.reason ? <p className="text-body-md text-muted-foreground">Motivo: {e.reason}</p> : null}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
