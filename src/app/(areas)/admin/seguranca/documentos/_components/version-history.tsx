import { CircleCheck, Clock, History } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { VersionSummary } from "@/modules/privacy";
import { Badge } from "@/shared/ui/badge";
import { DataTable } from "@/shared/ui/data-table";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { CancelScheduleButton } from "./cancel-schedule-button";
import { STATUS_VIEW } from "./publish-summary";

const ICON = { vigente: <CircleCheck />, agendada: <Clock />, anterior: <History /> } as const;

/** Every stored version of one document, newest first, with status (color + icon + text) and acceptances. */
export function VersionHistory({ docType, versions }: { docType: string; versions: readonly VersionSummary[] }) {
  return (
    <DataTable
      caption="Histórico de versões"
      rows={versions}
      rowKey={(v) => v.version}
      cardTitle={(v) => (
        <Link href={`/admin/seguranca/documentos/${docType}/${v.version}` as Route} className="font-semibold text-brand-text">
          Versão {v.version}
        </Link>
      )}
      empty="Nenhuma versão publicada ainda."
      columns={[
        {
          key: "version",
          header: "Versão",
          hideOnCard: true,
          cell: (v) => (
            <Link href={`/admin/seguranca/documentos/${docType}/${v.version}` as Route} className="inline-flex min-h-11 items-center font-semibold text-brand-text">
              {v.version}
            </Link>
          ),
        },
        { key: "status", header: "Situação", cell: (v) => <Badge tone={STATUS_VIEW[v.status].tone} icon={ICON[v.status]}>{STATUS_VIEW[v.status].label}</Badge> },
        { key: "effective", header: "Vigente desde", cell: (v) => formatDate(v.effectiveAt) },
        { key: "acceptances", header: "Aceites", align: "right", cell: (v) => formatInteger(v.acceptances) },
        { key: "reacceptance", header: "Novo aceite", cell: (v) => (v.requiresReacceptance ? "Pedido" : "Não pedido") },
      ]}
      actions={(v) => (v.status === "agendada" && v.acceptances === 0 ? <CancelScheduleButton docType={docType} version={v.version} /> : null)}
    />
  );
}
