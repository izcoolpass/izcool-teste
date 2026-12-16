import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import { GuardianRequestsSection, pendingGuardianRequests } from "@/modules/guardianship";
import { requireActor } from "@/modules/identity";
import { CHANGE_FIELD_LABEL, ChangeRequestReview, CpfReveal, membershipActor, pendingChangeRequests, type PendingChangeRequest } from "@/modules/membership";
import { clientTerms, memberKindWord, type ClientTerms } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDateTimeShort } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { ModerationTabs } from "../_moderacao/moderation-tabs";
import { revealRequestedCpfAction, reviewChangeRequestAction } from "../actions";
import { decideGuardianRequestAction } from "./actions";

export const metadata: Metadata = { title: "Solicitações" };

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Stitch 17 — corrections of name, CPF or birth date asked by members (US3.4), oldest first. */
export default async function RequestsPage() {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  const [requests, guardianRequests] = schoolId
    ? await Promise.all([pendingChangeRequests({ accountId: actor.accountId }, schoolId), pendingGuardianRequests({ accountId: actor.accountId }, schoolId)])
    : [[], []];
  const waiting = requests.length + guardianRequests.length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Solicitações"
        actions={waiting > 0 ? <Badge tone="warning">{waiting === 1 ? "1 pedido aguardando" : `${waiting} pedidos aguardando`}</Badge> : undefined}
        description="Correções de nome, CPF ou data de nascimento pedidas pelos membros. Confira com um documento (use Mostrar completo no CPF): ao aprovar, a carteirinha muda na hora."
      />
      <ModerationTabs active="solicitacoes" />
      {waiting === 0 ? (
        <EmptyState icon={<Inbox />} title="Nenhum pedido aguardando" reason={`Quando um membro pedir para corrigir o nome, o CPF ou a data de nascimento, ou alguém pedir para ser responsável por um ${t.student}, o pedido aparece aqui.`} />
      ) : requests.length > 0 ? (
        <ul aria-label="Pedidos de correção aguardando decisão" className="flex flex-col gap-4">
          {requests.map((r) => (
            <li key={r.id}>
              <RequestCard request={r} t={t} />
            </li>
          ))}
        </ul>
      ) : null}
      <GuardianRequestsSection requests={guardianRequests} action={decideGuardianRequestAction} />
    </div>
  );
}

/** One correction: who asked, what changes (old muted, new emphasised) and the decision buttons. */
function RequestCard({ request: r, t }: { request: PendingChangeRequest; t: ClientTerms }) {
  return (
    <Card as="article" aria-label={`${r.fullName}: ${CHANGE_FIELD_LABEL[r.field]}`} className="@container">
      <div className="grid gap-5 @[760px]:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_16rem] @[760px]:items-center @[760px]:gap-8">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-semibold">{r.fullName}</p>
          <p className="tabular text-label-sm text-muted-foreground">{upperFirst(memberKindWord(t, r.memberKind))} · {r.memberCode}</p>
          <p className="tabular text-label-sm text-muted-foreground">Pedido em {formatDateTimeShort(r.createdAt)}</p>
          {r.guardianName ? <p className="text-label-sm text-muted-foreground">Pedido feito por {r.guardianName} (responsável)</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-label-md text-subtle-foreground">Corrigir {CHANGE_FIELD_LABEL[r.field].toLowerCase()}</p>
          <dl className="grid gap-2 @[420px]:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-0.5 rounded-control bg-subtle px-3 py-2">
              <dt className="text-label-sm text-muted-foreground">Hoje</dt>
              <dd className="break-words text-muted-foreground line-through">{r.current}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 rounded-control bg-brand-soft px-3 py-2 ring-1 ring-brand">
              <dt className="text-label-sm text-brand-soft-foreground">Pedido</dt>
              <dd className="break-words font-semibold text-foreground">
                {r.field === "cpf" ? <CpfReveal id={r.id} idField="requestId" masked={r.requested} action={revealRequestedCpfAction} /> : r.requested}
              </dd>
            </div>
          </dl>
        </div>
        <ChangeRequestReview requestId={r.id} summary={`${r.fullName}: ${CHANGE_FIELD_LABEL[r.field]} → ${r.requested}`} action={reviewChangeRequestAction} />
      </div>
    </Card>
  );
}
