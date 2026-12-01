import { DataTable } from "@/shared/ui/data-table";
import type { ImportSummary } from "../application/imports";
import { IMPORT_FIELDS } from "../domain/csv";
import type { RegistrableKind } from "../domain/member";

const n = (v: number) => v.toLocaleString("pt-BR");
const Dash = () => <span className="text-muted-foreground">—</span>;

/** Lines the import will skip, one row per line with everything to fix on it. */
export function ImportErrorsTable({ summary, kind }: { summary: ImportSummary; kind: RegistrableKind }) {
  if (summary.errors.length === 0) return null;
  const label = (field: string | null) => IMPORT_FIELDS[kind].find((f) => f.key === field)?.label ?? null;
  return (
    <section aria-labelledby="erros" className="flex flex-col gap-2">
      <h2 id="erros" className="text-title-md">Linhas que não serão importadas</h2>
      <p className="text-body-md text-muted-foreground">Corrija na planilha, salve de novo e gere a prévia outra vez. O número é a linha no arquivo, contando o cabeçalho como linha 1.</p>
      <DataTable
        caption="Linhas com erro"
        columns={[
          { key: "line", header: "Linha", hideOnCard: true, cell: (e) => <span className="tabular font-semibold">{e.line}</span> },
          { key: "name", header: "Nome", cell: (e) => e.name ?? <Dash /> },
          {
            key: "issues",
            header: "O que corrigir",
            cell: (e) => (
              <ul className="flex flex-col gap-1">
                {e.issues.map((i) => (
                  <li key={`${i.field}-${i.message}`}>{label(i.field) ? <span className="font-semibold">{label(i.field)}: </span> : null}{i.message}</li>
                ))}
              </ul>
            ),
          },
        ]}
        rows={summary.errors}
        rowKey={(e) => String(e.line)}
        cardTitle={(e) => `Linha ${e.line}${e.name ? ` · ${e.name}` : ""}`}
      />
      {summary.errorsTruncated ? <p className="text-label-sm text-muted-foreground">Mostrando as primeiras {n(summary.errors.length)} linhas com erro.</p> : null}
    </section>
  );
}

/** Automatic fixes: the row imports anyway, the school just gets to see what was adjusted. */
export function ImportWarningsTable({ summary }: { summary: ImportSummary }) {
  if (summary.warnings.length === 0) return null;
  return (
    <section aria-labelledby="ajustes" className="flex flex-col gap-2">
      <h2 id="ajustes" className="text-title-md">Ajustes automáticos</h2>
      <p className="text-body-md text-muted-foreground">Estas linhas entram na importação. Conferimos o que foi ajustado para você.</p>
      <DataTable
        caption="Ajustes automáticos"
        columns={[
          { key: "line", header: "Linha", hideOnCard: true, cell: (w) => <span className="tabular font-semibold">{w.line}</span> },
          { key: "name", header: "Nome", cell: (w) => w.name ?? <Dash /> },
          { key: "message", header: "Ajuste", cell: (w) => w.message },
        ]}
        rows={summary.warnings}
        rowKey={(w) => `${w.line}-${w.message}`}
        cardTitle={(w) => `Linha ${w.line}${w.name ? ` · ${w.name}` : ""}`}
      />
      {summary.warningsTotal > summary.warnings.length ? <p className="text-label-sm text-muted-foreground">Mostrando os primeiros {n(summary.warnings.length)} de {n(summary.warningsTotal)} ajustes.</p> : null}
    </section>
  );
}
