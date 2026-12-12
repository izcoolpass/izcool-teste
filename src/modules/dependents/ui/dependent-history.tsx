import { Ban, CircleCheck, Clock, History, Lock, LockOpen, RotateCcw, UserMinus, XCircle } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDateTimeShort } from "@/shared/ui/format";
import { HISTORY_EVENT_LABEL, type DependentHistoryEvent } from "../domain/notices";
import type { DependentHistoryPage } from "../infrastructure/history-queries";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const EVENT_STYLE: Record<DependentHistoryEvent, { tone: Tone; icon: ReactNode }> = {
  requested: { tone: "warning", icon: <Clock aria-hidden /> },
  approved: { tone: "success", icon: <CircleCheck aria-hidden /> },
  rejected: { tone: "danger", icon: <XCircle aria-hidden /> },
  removed: { tone: "danger", icon: <UserMinus aria-hidden /> },
  suspended: { tone: "warning", icon: <Ban aria-hidden /> },
  reactivated: { tone: "success", icon: <RotateCcw aria-hidden /> },
  slot_release_requested: { tone: "info", icon: <Lock aria-hidden /> },
  slot_release_approved: { tone: "success", icon: <LockOpen aria-hidden /> },
  slot_release_rejected: { tone: "danger", icon: <XCircle aria-hidden /> },
};

/** D160 — the institution's history of dependents, newest first, 20 per page. `hrefFor` builds the link of another page. */
export function DependentHistory({ history, hrefFor }: { history: DependentHistoryPage; hrefFor: (page: number) => Route }) {
  if (history.rows.length === 0 && history.page === 1) {
    return <EmptyState icon={<History />} title="Nenhum registro ainda" reason="Pedidos, decisões, remoções e pedidos de vaga aparecem aqui." />;
  }
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <ul aria-label="Histórico de dependentes" className="flex flex-col divide-y divide-border">
          {history.rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 py-3">
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone={EVENT_STYLE[r.event].tone} icon={EVENT_STYLE[r.event].icon}>{HISTORY_EVENT_LABEL[r.event]}</Badge>
                <span className="tabular text-label-sm text-muted-foreground">{formatDateTimeShort(r.at)} · por {r.actorLabel}</span>
              </span>
              <span className="text-body-md break-words">
                {r.dependentFirstName ? <span className="font-semibold">{r.dependentFirstName}</span> : "Vaga"}
                {r.holderName ? ` · titular ${r.holderName}` : null}
              </span>
              {r.reason ? <span className="text-body-md break-words text-muted-foreground">Motivo: {r.reason}</span> : null}
            </li>
          ))}
        </ul>
      </Card>
      {history.page > 1 || history.hasMore ? (
        <nav aria-label="Páginas do histórico" className="flex flex-wrap items-center justify-between gap-3">
          {history.page > 1 ? <ButtonLink href={hrefFor(history.page - 1)} variant="secondary">Página anterior</ButtonLink> : <span />}
          <span className="tabular text-label-sm text-muted-foreground">Página {history.page}</span>
          {history.hasMore ? <ButtonLink href={hrefFor(history.page + 1)} variant="secondary">Próxima página</ButtonLink> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
