import { Receipt } from "lucide-react";
import { denyText } from "@/modules/counter";
import type { Route } from "next";
import type { ReactNode } from "react";
import { formatBrl } from "@/shared/domain/money";
import { Alert } from "@/shared/ui/alert";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger, formatTime } from "@/shared/ui/format";
import { Pagination } from "@/shared/ui/navigation";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import { dayLabel, DEFAULT_RANGE_DAYS, MAX_RANGE_DAYS, type Period } from "../domain/period";
import { ERASED_MEMBER_LABEL, MEMBER_KIND_LABEL, type StoreHistory, type StoreUse, type UseStatus } from "../domain/types";
import { StoreHistoryFilters } from "./store-history-filters";
import { UseStatusBadge } from "./use-status";

const when = (u: StoreUse) => `${formatDate(u.at, u.timeZone)}, ${formatTime(u.at, u.timeZone)}`;
const money = (cents: number | null) => (cents === null ? "—" : formatBrl(cents));

const columns: readonly Column<StoreUse>[] = [
  { key: "when", header: "Quando", hideOnCard: true, cell: (u) => <span className="tabular">{when(u)}</span> },
  { key: "school", header: "Instituição", cell: (u) => u.schoolName },
  {
    key: "card",
    header: "Carteirinha",
    cell: (u) => (
      <span className="flex flex-col">
        {u.memberCode ? <span className="tabular font-semibold">{u.memberCode}</span> : <span className="text-subtle-foreground">{ERASED_MEMBER_LABEL}</span>}
        {u.memberKind ? <span className="cell-sub text-xs text-subtle-foreground">{MEMBER_KIND_LABEL[u.memberKind]}</span> : null}
      </span>
    ),
  },
  { key: "benefit", header: "Benefício", cell: (u) => u.benefitTitle ?? "—" },
  { key: "attendant", header: "Atendente", cell: (u) => u.attendant },
  { key: "purchase", header: "Compra", align: "right", cell: (u) => money(u.purchaseCents) },
  { key: "saved", header: "Economia", align: "right", cell: (u) => (u.status === "approved" ? money(u.savedCents) : "—") },
  { key: "status", header: "Situação", cell: (u) => <UseStatusBadge status={u.status} courtesy={u.courtesy} offline={u.offline} reason={u.denyReason ? denyText(u.denyReason as Parameters<typeof denyText>[0]).title : null} /> },
];

interface Props {
  history: StoreHistory;
  period: Period;
  status: UseStatus | undefined;
  page: number;
  pageCount: number;
  /** D147: the owner's "Cancelar" for a use still cancellable; the page passes it so this module stays free of the counter. */
  cancelFor?: (use: StoreUse, label: string) => ReactNode;
}

/** US9.2 — the summary of the range, the filters, the uses and the spreadsheet. No CPF, name or photo of any member. */
export function StoreHistoryView({ history, period, status, page, pageCount, cancelFor }: Props) {
  const params = (extra: Record<string, string>) => new URLSearchParams({ de: period.from, ate: period.to, ...(status ? { situacao: status } : {}), ...extra }).toString();
  const range = `de ${dayLabel(period.from)} a ${dayLabel(period.to)}`;
  return (
    <div className="flex flex-col gap-6">
      {period.fellBack ? (
        <Alert tone="warning" title="Não usamos o período digitado">
          Confira as datas: a primeira tem de vir antes da última, e o período vai até {MAX_RANGE_DAYS} dias. Mostramos os últimos {DEFAULT_RANGE_DAYS} dias.
        </Alert>
      ) : null}
      <StatGrid columns={2}>
        <StatCard label="Usos registrados" value={formatInteger(history.usesCount)} hint={range} />
        <StatCard label="Economia concedida" value={formatBrl(history.totalSavedCents)} hint="Usos cancelados não entram" />
      </StatGrid>
      <StoreHistoryFilters from={period.from} to={period.to} status={status} exportHref={`/parceiro/historico/exportar?${params({})}`} />
      <DataTable
        caption="Usos de benefícios na loja"
        columns={cancelFor ? [...columns, { key: "actions", header: <span className="sr-only">Ações</span>, cell: (u) => (u.cancellable ? cancelFor(u, `${u.memberCode ?? ERASED_MEMBER_LABEL} em ${when(u)}`) : null) }] : columns}
        rows={history.rows}
        rowKey={(u) => u.id}
        cardTitle={(u) => <span className="tabular">{when(u)}</span>}
        empty={<EmptyState icon={<Receipt />} title="Nenhum uso neste período" reason="Escolha outras datas ou limpe a situação. Cada desconto registrado no balcão aparece aqui." />}
      />
      <Pagination page={page} pageCount={pageCount} total={history.listed} noun="usos" hrefFor={(p) => `/parceiro/historico?${params({ pagina: String(p) })}` as Route} />
    </div>
  );
}
