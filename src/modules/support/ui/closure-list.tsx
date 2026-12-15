import { Inbox } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { Pagination } from "@/shared/ui/navigation";
import type { ClosurePage, ClosureRow } from "../application/closure-ports";
import { CLOSURE_STATUS_LABEL, CLOSURE_TARGET_DAYS, closureWait, type ClosureRequestStatus } from "../domain/closure";
import { formatWhen } from "./account-views";

const TONE: Record<ClosureRequestStatus, BadgeTone> = { new: "warning", in_contact: "info", concluded: "success", cancelled: "neutral" };

export function ClosureStatusBadge({ status }: { status: ClosureRequestStatus }) {
  return <Badge tone={TONE[status]}>{CLOSURE_STATUS_LABEL[status]}</Badge>;
}

/** How long the request waits (or waited); past the target it says so in words, not only in color. */
export function ClosureWait({ request, now }: { request: Pick<ClosureRow, "createdAt" | "closedAt">; now: Date }) {
  const { days, late } = closureWait(request, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular">{days === 0 ? "Menos de 1 dia" : days === 1 ? "1 dia" : `${days} dias`}</span>
      {late ? <Badge tone="danger">Passou de {CLOSURE_TARGET_DAYS} dias</Badge> : null}
    </span>
  );
}

const hrefOf = (r: ClosureRow) => `/admin/encerramentos/${r.id}` as Route;

/** D163 — every request: the open ones first, the one waiting longest on top. */
export function ClosureList({ data, now }: { data: ClosurePage; now: Date }) {
  const columns: readonly Column<ClosureRow>[] = [
    {
      key: "name", header: "Pessoa", hideOnCard: true,
      cell: (r) => <Link href={hrefOf(r)} className="font-semibold text-foreground no-underline hover:underline">{r.fullName}</Link>,
    },
    { key: "email", header: "E-mail de entrada", cell: (r) => <span className="break-all">{r.email}</span> },
    { key: "status", header: "Situação", cell: (r) => <ClosureStatusBadge status={r.status} /> },
    { key: "created", header: "Pedido em", cell: (r) => <span className="tabular whitespace-nowrap">{formatWhen(r.createdAt)}</span> },
    { key: "wait", header: "Tempo", cell: (r) => <ClosureWait request={r} now={now} /> },
  ];
  return (
    <div className="flex flex-col">
      <DataTable
        caption="Pedidos de encerramento"
        columns={columns}
        rows={data.rows}
        rowKey={(r) => r.id}
        cardTitle={(r) => <Link href={hrefOf(r)} className="text-foreground no-underline">{r.fullName}</Link>}
        empty={<EmptyState icon={<Inbox />} title="Nenhum pedido de encerramento" reason="Quando alguém com acesso de equipe pedir para encerrar a conta, o pedido aparece aqui." />}
      />
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={(p) => `/admin/encerramentos?pagina=${p}` as Route} noun="pedidos" nounOne="pedido" />
    </div>
  );
}
