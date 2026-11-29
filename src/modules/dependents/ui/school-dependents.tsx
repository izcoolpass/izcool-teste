import { CircleCheck, Inbox, UserPlus } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import { clientTerms, memberKindWord, type ClientKind } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import type { PendingDependent } from "../application/ports";
import { relationshipText } from "../domain/dependent";
import type { ApprovedDependent } from "../infrastructure/dependent-queries";
import { DependentReview } from "./dependent-review";
import { RemoveDependentButton } from "./remove-dependent-button";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const OWN_HOUSEHOLD = "Envolve a sua própria família: outra pessoa decide este pedido.";

function PendingCard({ r, kind, decide }: { r: PendingDependent; kind: ClientKind; decide: Action }) {
  const t = clientTerms(kind);
  return (
    <Card as="article" aria-label={`${r.fullName}, dependente de ${r.holderName}`} className="@container">
      <div className="grid gap-5 @[760px]:grid-cols-[minmax(0,1fr)_16rem] @[760px]:items-center @[760px]:gap-8">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <UserPlus aria-hidden className="size-4 shrink-0" />
            {r.fullName}
            <Badge tone={r.adult ? "info" : "neutral"}>{r.adult ? "Maior de idade" : "Menor de idade"}</Badge>
          </p>
          <p className="tabular text-label-sm text-muted-foreground">
            CPF {r.maskedCpf} · nascimento {formatDate(r.birthDate, "UTC")}{r.maskedEmail ? ` · ${r.maskedEmail}` : ""}
          </p>
          <p className="text-body-md">
            {relationshipText(r.relationship, r.relationshipNote)} de <span className="font-semibold">{r.holderName}</span>{" "}
            <span className="text-label-sm text-muted-foreground">({memberKindWord(t, r.holderKind)} · vaga {r.slotIndex})</span>
          </p>
          <p className="tabular text-label-sm text-muted-foreground">Pedido em {formatDateTimeShort(r.requestedAt)}</p>
          {r.ownHousehold ? <p className="text-label-sm text-muted-foreground">{OWN_HOUSEHOLD}</p> : null}
        </div>
        <DependentReview memberId={r.memberId} summary={`${r.fullName} → ${r.holderName}`} adult={r.adult} action={decide} disabled={r.ownHousehold} />
      </div>
    </Card>
  );
}

function ApprovedRow({ d, kind, remove }: { d: ApprovedDependent; kind: ClientKind; remove: Action }) {
  const t = clientTerms(kind);
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2 font-semibold">
          <Link href={`/escola/dependentes/${d.memberId}` as Route} className="inline-flex min-h-11 items-center text-brand-text underline-offset-4 hover:underline">{d.fullName}</Link>
          <Badge tone="success" icon={<CircleCheck aria-hidden />}>Aprovado</Badge>
        </span>
        <span className="tabular text-label-sm text-muted-foreground">CPF {d.maskedCpf} · {relationshipText(d.relationship, d.relationshipNote)} de {d.holderName} ({memberKindWord(t, d.holderKind)})</span>
        {d.ownHousehold ? <span className="text-label-sm text-muted-foreground">{OWN_HOUSEHOLD}</span> : null}
      </div>
      {d.ownHousehold ? null : <RemoveDependentButton memberId={d.memberId} name={d.fullName} action={remove} />}
    </li>
  );
}

/** D144 — the school's queue of dependent requests, then the approved ones with the way to remove them. */
export function SchoolDependents({ pending, approved, kind, decide, remove }: {
  pending: readonly PendingDependent[];
  approved: readonly ApprovedDependent[];
  kind: ClientKind;
  decide: Action;
  remove: Action;
}) {
  const t = clientTerms(kind);
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="pedidos-dependentes" className="flex flex-col gap-4">
        <h2 id="pedidos-dependentes" className="text-title-md">Pedidos aguardando</h2>
        {pending.length === 0 ? (
          <EmptyState icon={<Inbox />} title="Nenhum pedido aguardando" reason={`Quando um ${t.student} pedir um dependente, o pedido aparece aqui.`} />
        ) : (
          <ul aria-label="Pedidos de dependentes aguardando decisão" className="flex flex-col gap-4">
            {pending.map((r) => (
              <li key={r.memberId}>
                <PendingCard r={r} kind={kind} decide={decide} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="dependentes-aprovados" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="dependentes-aprovados" className="text-title-md">Dependentes aprovados</h2>
          <p className="text-body-md text-muted-foreground">Remover exige um motivo. A vaga continua travada até o fim dos 6 meses da aprovação.</p>
        </div>
        {approved.length === 0 ? (
          <p className="text-body-md text-muted-foreground">Nenhum dependente aprovado ainda.</p>
        ) : (
          <Card>
            <ul aria-label="Dependentes aprovados" className="flex flex-col divide-y divide-border">
              {approved.map((d) => (
                <ApprovedRow key={d.memberId} d={d} kind={kind} remove={remove} />
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
