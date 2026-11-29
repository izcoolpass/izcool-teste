import type { Metadata } from "next";
import type { Route } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { kindLabel, securityEventDetail, securityReads, type SecurityEventDetail } from "@/modules/security";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatInteger } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { whenLabel } from "../../_filters/filter-fields";
import { isSuperAdmin } from "../../_filters/viewer";
import { ActorCell, WhereCell } from "../_components/events-table";
import { ResolveDialog } from "../_components/resolve-dialog";
import { SeverityBadge } from "../_components/severity-badge";

export const metadata: Metadata = { title: "Evento de segurança" };

function Facts({ event }: { event: SecurityEventDetail }) {
  const rows: Array<[string, ReactNode]> = [
    ["Gravidade", <SeverityBadge key="s" severity={event.severity} />],
    ["Tipo", `${kindLabel(event.kind)} (${event.kind})`],
    ["Primeira vez", whenLabel(event.firstSeenAt)],
    ["Última vez", whenLabel(event.lastSeenAt)],
    ["Vezes", formatInteger(event.occurrences)],
    ["Quem", <ActorCell key="a" actor={event.actor} />],
    ["Onde", <WhereCell key="w" row={event} />],
    ["Código do erro", event.digest ?? "—"],
    ["Instituição", event.schoolName ?? "—"],
    ["Loja", event.partnerName ?? "—"],
    ["IP", event.ip ?? "—"],
    ["Aparelho", event.userAgent ?? "—"],
    ["Mensagem", event.message ?? "—"],
    ["Verificado em", event.resolvedAt ? whenLabel(event.resolvedAt) : "Ainda não"],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[12rem_1fr]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-label-md text-muted-foreground">{term}</dt>
          <dd className="min-w-0 break-words text-body-md">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** D118 — one event with every field, read-only. */
export default async function SecurityEventPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("admin");
  const { id } = await params;
  const result = await securityEventDetail(securityReads, { accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) }, id);
  if (!result.success) {
    if (result.error.code === "NOT_FOUND") notFound();
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Evento de segurança" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const event = result.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={kindLabel(event.kind)}
        description={whenLabel(event.lastSeenAt)}
        back={<BackLink href={"/admin/seguranca" as Route}>Segurança</BackLink>}
        actions={
          event.resolvedAt ? null : (
            <ResolveDialog scope="one" eventId={event.id} triggerLabel="Marcar como verificado" title="Marcar este evento como verificado" description="Use quando a equipe já olhou e está tudo certo. Se o mesmo problema voltar, aparece um evento novo." />
          )
        }
      />
      <Card aria-labelledby="dados">
        <CardHeader id="dados" title="Dados do evento" description="Já sem dados pessoais: o filtro do registro roda antes de gravar." />
        <Facts event={event} />
      </Card>
      <Card aria-labelledby="extras">
        <CardHeader id="extras" title="Detalhes técnicos" />
        <pre className="tabular max-h-96 overflow-auto rounded-control bg-subtle p-3 text-label-sm whitespace-pre-wrap break-words">{JSON.stringify(event.metadata, null, 2)}</pre>
      </Card>
    </div>
  );
}
