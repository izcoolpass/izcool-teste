import { ScrollText } from "lucide-react";
import { actionLabel, type AuditRow } from "@/modules/security";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { whenLabel } from "../../../_filters/filter-fields";
import { ShortId } from "../../../_filters/short-id";
import { ActorCell } from "../../_components/events-table";

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** Before and after as the chain stored them (already masked). Native <details>: keyboard and screen reader friendly. */
function Changes({ row }: { row: AuditRow }) {
  if (row.before === null && row.after === null) return null;
  return (
    <details className="group min-w-0">
      <summary className="inline-flex min-h-9 cursor-pointer items-center text-label-md font-semibold text-brand-text pointer-coarse:min-h-11">Ver antes e depois</summary>
      <div className="mt-2 grid grid-cols-1 gap-2 @[600px]:grid-cols-2">
        {([["Antes", row.before], ["Depois", row.after]] as const).map(([title, value]) => (
          <div key={title}>
            <p className="text-label-sm text-muted-foreground">{title}</p>
            <pre className="tabular max-h-64 overflow-auto rounded-control bg-subtle p-2 text-label-sm whitespace-pre-wrap break-words">{value === null ? "—" : pretty(value)}</pre>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Justification and the before/after diff share one column so the table fits the admin width. */
function Details({ row }: { row: AuditRow }) {
  if (!row.justification && row.before === null && row.after === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-col gap-1">
      {row.justification ? <span>{row.justification}</span> : null}
      <Changes row={row} />
    </span>
  );
}

const scope = (row: AuditRow) => [row.schoolName, row.partnerName].filter(Boolean).join(" · ");

const columns: readonly Column<AuditRow>[] = [
  { key: "when", header: "Quando", cell: (r) => <span className="tabular whitespace-nowrap">{whenLabel(r.createdAt)}</span> },
  {
    key: "action",
    header: "Ação",
    hideOnCard: true,
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-semibold">{actionLabel(r.action)}</span>
        <span title={r.action} className="cell-sub tabular text-label-sm text-muted-foreground">{r.action}</span>
      </span>
    ),
  },
  { key: "actor", header: "Quem", cell: (r) => <ActorCell actor={r.actor} /> },
  {
    key: "entity",
    header: "Registro",
    cell: (r) => (
      <span className="flex min-w-0 flex-col">
        <span>{r.entity}</span>
        {r.entityId ? <ShortId id={r.entityId} /> : null}
        {scope(r) ? <span title={scope(r)} className="cell-sub text-label-sm text-muted-foreground">{scope(r)}</span> : null}
      </span>
    ),
  },
  { key: "details", header: "Detalhes", className: "min-w-48", cell: (r) => <Details row={r} /> },
];

export function AuditList({ rows }: { rows: readonly AuditRow[] }) {
  return (
    <DataTable
      caption="Registros da auditoria, do mais recente para o mais antigo"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      cardTitle={(r) => <span className="font-semibold">{actionLabel(r.action)}</span>}
      empty={<EmptyState icon={<ScrollText />} title="Nenhum registro com esses filtros" reason="Amplie o período ou limpe os filtros para ver mais registros." />}
    />
  );
}
