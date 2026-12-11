import { CircleCheck, Clock, Lock, UsersRound, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { clientTerms } from "@/shared/domain/client-terms";
import { Badge, SoonTag } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import type { OwnDependent, OwnDependentsView } from "../application/ports";
import { DEPENDENT_STATUS_LABEL, RELATIONSHIP_LABEL, type SlotView } from "../domain/dependent";
import type { OwnSlotRelease } from "../infrastructure/privileged-dependent-store";
import { DependentRequestForm } from "./dependent-request-form";
import { RemoveDependentButton, WithdrawDependentButton } from "./remove-dependent-button";
import { SlotReleaseStatus } from "./slot-release-status";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function SlotStatus({ slot }: { slot: SlotView }): ReactNode {
  if (slot.state === "available") return <Badge tone="success" icon={<CircleCheck aria-hidden />}>Livre</Badge>;
  if (slot.state === "pending") return <Badge tone="warning" icon={<Clock aria-hidden />}>Em análise</Badge>;
  if (slot.state === "approved") return <Badge tone="success" icon={<CircleCheck aria-hidden />}>Em uso</Badge>;
  if (slot.state === "locked") return <Badge icon={<Lock aria-hidden />}>Travada até {slot.lockedUntil ? formatDate(slot.lockedUntil) : "o fim do prazo"}</Badge>;
  return <SoonTag />;
}

function Slots({ slots, dependents, releases, org, requestRelease }: { slots: readonly SlotView[]; dependents: readonly OwnDependent[]; releases: readonly OwnSlotRelease[]; org: string; requestRelease: Action }) {
  const names = new Map(dependents.map((d) => [d.memberId, d.fullName]));
  const bySlot = new Map(releases.map((r) => [r.slotIndex, r]));
  return (
    <ul aria-label="Vagas de dependentes" className="grid gap-3 md:grid-cols-2">
      {slots.map((slot) => {
        const release = slot.state === "locked" ? bySlot.get(slot.index) : undefined;
        return (
          <li key={slot.index} className="flex flex-col gap-3 rounded-control bg-subtle px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-label-sm text-muted-foreground">Vaga {slot.index}</span>
                <span className="font-semibold break-words">{(slot.memberId && names.get(slot.memberId)) || (slot.type === "paid" ? "Vaga extra" : "Vaga grátis")}</span>
              </span>
              <SlotStatus slot={slot} />
            </div>
            {release ? <SlotReleaseStatus release={release} org={org} action={requestRelease} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function DependentRow({ d, remove }: { d: OwnDependent; remove: Action }) {
  const relation = d.relationshipNote ? `${RELATIONSHIP_LABEL[d.relationship]} (${d.relationshipNote})` : RELATIONSHIP_LABEL[d.relationship];
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{d.fullName}</span>
          <Badge tone={d.status === "approved" ? "success" : d.status === "pending" ? "warning" : "danger"} icon={d.status === "approved" ? <CircleCheck aria-hidden /> : d.status === "pending" ? <Clock aria-hidden /> : <XCircle aria-hidden />}>
            {DEPENDENT_STATUS_LABEL[d.status]}
          </Badge>
        </span>
        <span className="tabular text-label-sm text-muted-foreground">{relation} · nascimento {formatDate(d.birthDate, "UTC")} · pedido em {formatDateTimeShort(d.requestedAt)}</span>
        {d.status === "approved" && d.hasLogin ? <span className="text-label-sm text-muted-foreground">Entra com login próprio.</span> : null}
        {d.status === "rejected" && d.rejectionReason ? <span className="text-body-md">Motivo da recusa: {d.rejectionReason}</span> : null}
      </div>
      {d.status === "pending" ? <WithdrawDependentButton memberId={d.memberId} action={remove} /> : null}
      {d.status === "approved" ? <RemoveDependentButton memberId={d.memberId} name={d.fullName} action={remove} /> : null}
    </li>
  );
}

/** D144 — the holder's page: slots, the people asked for, and the request form while a free slot is open. */
export function OwnDependents({ view, releases, request, remove, requestRelease }: { view: OwnDependentsView; releases: readonly OwnSlotRelease[]; request: Action; remove: Action; requestRelease: Action }) {
  const t = clientTerms(view.clientKind);
  const canAsk = view.slots.some((s) => s.state === "available" && s.type === "free");
  return (
    <div className="flex flex-col gap-6">
      <Card aria-labelledby="vagas">
        <CardHeader id="vagas" title="Vagas" description="Cada vaga grátis vale para uma pessoa. Depois de uma remoção, a vaga fica travada até o fim dos 6 meses da aprovação. As vagas extras chegam em breve." />
        <Slots slots={view.slots} dependents={view.dependents} releases={releases} org={t.org} requestRelease={requestRelease} />
      </Card>
      {view.dependents.length > 0 ? (
        <Card aria-labelledby="pessoas">
          <CardHeader id="pessoas" title="Seus dependentes" />
          <ul className="flex flex-col divide-y divide-border">
            {view.dependents.map((d) => (
              <DependentRow key={`${d.memberId}-${d.status}`} d={d} remove={remove} />
            ))}
          </ul>
        </Card>
      ) : null}
      <Card aria-labelledby="pedir">
        <CardHeader id="pedir" title="Pedir um dependente" description={`A ${t.staff} confere o pedido e responde por e-mail.`} action={<UsersRound aria-hidden className="size-5 text-muted-foreground" />} />
        {!view.enabled ? (
          <p className="text-body-md text-muted-foreground">{`Esta ${t.org} não aceita pedidos novos de dependentes agora. Quem já está na lista continua aqui e pode ser removido.`}</p>
        ) : (
          // Stays mounted when the request takes the last slot, so "Pedido enviado" and the WhatsApp button survive the refresh.
          <DependentRequestForm action={request} org={t.org} staff={t.staff} whatsapp={view.schoolWhatsapp} canAsk={canAsk} />
        )}
      </Card>
    </div>
  );
}
