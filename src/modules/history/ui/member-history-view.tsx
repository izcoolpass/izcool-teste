import { Receipt } from "lucide-react";
import type { Route } from "next";
import { formatBrl } from "@/shared/domain/money";
import { ButtonLink } from "@/shared/ui/button-link";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger, formatTime } from "@/shared/ui/format";
import { Pagination } from "@/shared/ui/navigation";
import { HighlightCard } from "@/shared/ui/stats";
import { UNAVAILABLE_BENEFIT_LABEL, UNAVAILABLE_STORE_LABEL, type MemberHistory, type MemberUse } from "../domain/types";
import { UseStatusBadge } from "./use-status";

const when = (u: MemberUse) => `${formatDate(u.at, u.timeZone)}, ${formatTime(u.at, u.timeZone)}`;

const columns: readonly Column<MemberUse>[] = [
  { key: "when", header: "Quando", hideOnCard: true, cell: (u) => <span className="tabular">{when(u)}</span> },
  { key: "store", header: "Loja", cell: (u) => u.storeName ?? UNAVAILABLE_STORE_LABEL },
  { key: "benefit", header: "Benefício", cell: (u) => u.benefitTitle ?? UNAVAILABLE_BENEFIT_LABEL },
  {
    key: "saved",
    header: "Você economizou",
    align: "right",
    cell: (u) => (u.status === "approved" && u.savedCents > 0 ? formatBrl(u.savedCents) : "—"),
  },
  { key: "status", header: "Situação", cell: (u) => <UseStatusBadge status={u.status} courtesy={u.courtesy} /> },
];

/** US9.1 — the number the member shows at home, then every use, newest first. `org` is "escola" or "empresa" (D143). */
export function MemberHistoryView({ history, page, pageCount, org }: { history: MemberHistory; page: number; pageCount: number; org: string }) {
  if (history.listed === 0) {
    return (
      <EmptyState
        zeca
        icon={<Receipt />}
        title="Você ainda não usou nenhum benefício"
        reason={`Mostre a carteirinha no balcão de uma loja parceira da sua ${org}. Cada uso aparece aqui, com quanto você economizou.`}
        action={<ButtonLink href="/carteirinha/beneficios">Ver benefícios</ButtonLink>}
      />
    );
  }
  const uses = history.usesCount;
  return (
    <div className="flex flex-col gap-6">
      <HighlightCard
        label="Você já economizou"
        value={formatBrl(history.totalSavedCents)}
        description={`${formatInteger(uses)} ${uses === 1 ? "uso" : "usos"} nas lojas parceiras da sua ${org}. Usos cancelados não entram na conta.`}
      />
      <DataTable
        caption="Seus usos de benefícios"
        columns={columns}
        rows={history.rows}
        rowKey={(u) => u.id}
        cardTitle={(u) => <span className="tabular">{when(u)}</span>}
      />
      <Pagination page={page} pageCount={pageCount} total={history.listed} noun="usos" hrefFor={(p) => `/carteirinha/historico?pagina=${p}` as Route} />
    </div>
  );
}
