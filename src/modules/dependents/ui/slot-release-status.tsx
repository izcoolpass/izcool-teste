import { CircleCheck, Clock, Info, XCircle } from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import type { OwnSlotRelease } from "../infrastructure/privileged-dependent-store";
import { SlotReleaseRequest } from "./slot-release-request";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const REQUEST_BADGE = {
  pending: { tone: "warning", icon: <Clock aria-hidden />, text: "Pedido em análise" },
  approved: { tone: "success", icon: <CircleCheck aria-hidden />, text: "Vaga liberada" },
  rejected: { tone: "danger", icon: <XCircle aria-hidden />, text: "Pedido recusado" },
} as const;

/** Why the request is not offered right now (the request itself, when there is one, is shown instead). */
function notOffered(release: OwnSlotRelease, org: string): string | null {
  const e = release.eligibility;
  if (e.kind === "switch_off") return `A ${org} não recebe pedidos para liberar vagas. A vaga libera sozinha no fim da trava.`;
  if (e.kind === "too_soon") return `Você pode pedir para liberar esta vaga a partir de ${formatDate(e.from)} (30 dias depois da remoção).`;
  if (e.kind === "already_requested") return "Você já fez o pedido desta trava. Cada trava aceita um pedido só.";
  return null;
}

/** D160 — under a locked slot: when it unlocks, the request made for this lock, or why the request is not offered. */
export function SlotReleaseStatus({ release, org, action }: { release: OwnSlotRelease; org: string; action: Action }) {
  const r = release.request;
  const badge = r ? REQUEST_BADGE[r.status] : null;
  const reason = r ? null : notOffered(release, org);
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3 text-body-md">
      {release.lockedUntil ? <p className="tabular">Libera sozinha em {formatDate(release.lockedUntil)}.</p> : null}
      {r && badge ? (
        <div className="flex flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={badge.tone} icon={badge.icon}>{badge.text}</Badge>
            <span className="tabular text-label-sm text-muted-foreground">pedido em {formatDateTimeShort(r.createdAt)}</span>
          </span>
          {r.status === "rejected" && r.decisionReason ? <p>Motivo da recusa: {r.decisionReason}</p> : null}
          {r.status === "pending" ? <p className="text-muted-foreground">{`A ${org} vai responder na sua caixa de notificações.`}</p> : null}
        </div>
      ) : null}
      {reason ? (
        <p className="flex items-start gap-2 text-muted-foreground">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          {reason}
        </p>
      ) : null}
      {release.eligibility.kind === "eligible" ? <SlotReleaseRequest slotIndex={release.slotIndex} org={org} action={action} /> : null}
    </div>
  );
}
