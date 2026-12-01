import { Send } from "lucide-react";
import { Card, CardHeader } from "@/shared/ui/card";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger, formatTime } from "@/shared/ui/format";
import { PAUSABLE_SOURCE_LABEL, type PausableSource } from "../domain/platform";
import type { SendRow } from "../infrastructure/privileged-platform-reads";

const sourceLabel = (source: string) => (source === "system" ? "Sistema" : (PAUSABLE_SOURCE_LABEL[source as PausableSource] ?? source));
const count = (key: keyof SendRow) => (row: SendRow) => formatInteger(Number(row[key]));

const COLUMNS: readonly Column<SendRow>[] = [
  { key: "title", header: "Aviso", hideOnCard: true, cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.title}</span><span className="tabular text-label-sm text-muted-foreground">{formatDate(r.createdAt)}, {formatTime(r.createdAt)}</span></span> },
  { key: "source", header: "Tipo", cell: (r) => sourceLabel(r.source) },
  { key: "recipients", header: "Contas", cell: count("recipients"), align: "right" },
  { key: "pushQueued", header: "Push na fila", cell: count("pushQueued"), align: "right" },
  { key: "skippedCap", header: "Fora pelo teto", cell: count("skippedCap"), align: "right" },
  { key: "devicesTargeted", header: "Aparelhos", cell: count("devicesTargeted"), align: "right" },
  { key: "delivered", header: "Entregues", cell: count("delivered"), align: "right" },
  { key: "failed", header: "Falhas", cell: count("failed"), align: "right" },
  { key: "removed", header: "Removidos", cell: count("removed"), align: "right" },
  { key: "displayed", header: "Exibidos", cell: count("displayed"), align: "right" },
  { key: "clicked", header: "Clicados", cell: count("clicked"), align: "right" },
  { key: "readInInbox", header: "Lidos", cell: count("readInInbox"), align: "right" },
];

/** D155 — the last sends with their delivery numbers: a table from 600 px of width, one card per send below. */
export function SendsTable({ rows }: { rows: readonly SendRow[] }) {
  return (
    <Card aria-labelledby="envios-recentes">
      <CardHeader id="envios-recentes" title="Envios recentes" description="Os 20 mais recentes. Exibidos e clicados dependem do aparelho avisar de volta, então são aproximados." />
      <div className="mt-4">
        <DataTable
          caption="Envios recentes da plataforma" columns={COLUMNS} rows={rows} rowKey={(r) => r.id}
          cardTitle={(r) => (
            <span className="flex flex-col">
              <span className="font-display font-semibold">{r.title}</span>
              <span className="tabular text-label-sm font-normal text-muted-foreground">{formatDate(r.createdAt)}, {formatTime(r.createdAt)}</span>
            </span>
          )}
          empty={<EmptyState icon={<Send />} title="Nenhum envio ainda" reason="Quando você mandar um aviso ou o sistema enviar um push, o resultado aparece aqui." />}
        />
      </div>
    </Card>
  );
}
