import type { Route } from "next";
import Link from "next/link";
import { formatBrPhone } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import type { ClosureDetail } from "../application/closure-ports";
import { soleAdminMessage } from "../domain/closure";
import { Fact } from "./account-detail-sections";
import { formatWhen } from "./account-views";
import { ClosureWait } from "./closure-list";

/** Who asked, who to contact and why; once closed, also how it ended. */
export function ClosureFacts({ closure, now }: { closure: ClosureDetail; now: Date }) {
  return (
    <Card aria-labelledby="pedido-title">
      <CardHeader id="pedido-title" title="Pedido" />
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label="Pedido em">{formatWhen(closure.createdAt)}</Fact>
        <Fact label={closure.closedAt ? "Tempo até fechar" : "Aberto há"}><ClosureWait request={closure} now={now} /></Fact>
        <Fact label="Nome para contato">{closure.contactName}</Fact>
        <Fact label="E-mail para contato"><a href={`mailto:${closure.contactEmail}`} className="break-all">{closure.contactEmail}</a></Fact>
        <Fact label="Telefone">{closure.contactPhone ? <a href={`tel:${closure.contactPhone}`}>{formatBrPhone(closure.contactPhone)}</a> : "Não informado"}</Fact>
        <Fact label="Melhor horário">{closure.bestTime ?? "Não informado"}</Fact>
        <div className="sm:col-span-2"><Fact label="Mensagem"><span className="whitespace-pre-line">{closure.message}</span></Fact></div>
        {closure.closedAt ? (
          <>
            <Fact label="Fechado em">{formatWhen(closure.closedAt)}</Fact>
            <Fact label="Fechado por">{closure.withdrawn ? "A própria pessoa retirou o pedido" : (closure.closedByName ?? "—")}</Fact>
            {closure.closeReason ? <div className="sm:col-span-2"><Fact label="Motivo">{closure.closeReason}</Fact></div> : null}
            {closure.internalNote ? <div className="sm:col-span-2"><Fact label="Notas internas"><span className="whitespace-pre-line">{closure.internalNote}</span></Fact></div> : null}
          </>
        ) : null}
      </dl>
    </Card>
  );
}

/** The roles the account holds NOW, with plan and contract, and what still blocks the conclusion. */
export function ClosureAccess({ closure }: { closure: ClosureDetail }) {
  return (
    <Card aria-labelledby="acessos-title">
      <CardHeader id="acessos-title" title="Acessos e contrato" action={<Link href={`/admin/contas/${closure.accountId}` as Route}>Abrir a conta</Link>} />
      <div className="flex flex-col gap-4">
        {closure.closedAt === null && closure.soleAdminOf.length > 0 ? (
          <Alert tone="warning" title="Ainda não dá para concluir">
            <ul className="flex flex-col gap-1">
              {closure.soleAdminOf.map((scope) => <li key={`${scope.role}:${scope.name}`}>{soleAdminMessage(scope)}</li>)}
            </ul>
          </Alert>
        ) : null}
        {closure.roles.length === 0 ? <p className="text-body-md text-muted-foreground">A conta não tem acesso de equipe ativo.</p> : null}
        <ul className="flex flex-col divide-y divide-border">
          {closure.roles.map((lines) => (
            <li key={lines[0]} className="flex flex-col gap-1 py-3 text-body-md first:pt-0">
              {lines.map((line, i) => <span key={line} className={i === 0 ? "font-semibold" : "text-muted-foreground"}>{line}</span>)}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
