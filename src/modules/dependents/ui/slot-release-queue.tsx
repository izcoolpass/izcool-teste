import { Inbox, Lock } from "lucide-react";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import type { PendingSlotRelease } from "../infrastructure/history-queries";
import { SlotReleaseReview } from "./slot-release-review";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * D160 — the pending requests to free a locked slot, oldest first. `decide` is null for whoever only reads
 * (the secretaria): `readOnlyNote` then says who decides. `schoolId` only for the super admin.
 */
export function SlotReleaseQueue({ requests, decide, readOnlyNote, schoolId }: { requests: readonly PendingSlotRelease[]; decide: Action | null; readOnlyNote?: string; schoolId?: string }) {
  if (requests.length === 0) {
    return <EmptyState icon={<Inbox />} title="Nenhum pedido de vaga aguardando" reason="Quando um titular pedir para liberar uma vaga travada, o pedido aparece aqui." />;
  }
  return (
    <ul aria-label="Pedidos para liberar vaga aguardando decisão" className="flex flex-col gap-4">
      {requests.map((r) => (
        <li key={r.requestId}>
          <Card as="article" aria-label={`Vaga ${r.slotIndex} de ${r.holderName}`} className="@container">
            <div className="grid gap-5 @[760px]:grid-cols-[minmax(0,1fr)_16rem] @[760px]:items-center @[760px]:gap-8">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <Lock aria-hidden className="size-4 shrink-0" />
                  Vaga {r.slotIndex} de {r.holderName}
                </p>
                <p className="tabular text-label-sm text-muted-foreground">
                  {r.removedFirstName ? `Removido: ${r.removedFirstName} · ` : ""}travada até {formatDate(r.lockedUntil, "UTC")} · pedido em {formatDateTimeShort(r.requestedAt)}
                </p>
                <p className="text-body-md break-words">Motivo do titular: {r.reason}</p>
              </div>
              {decide ? (
                <SlotReleaseReview requestId={r.requestId} summary={`Vaga ${r.slotIndex} de ${r.holderName}`} action={decide} schoolId={schoolId} />
              ) : (
                <p className="text-label-sm text-muted-foreground">{readOnlyNote}</p>
              )}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
