import type { ImportSummary } from "../application/imports";
import { IMPORT_FIELDS } from "../domain/csv";
import type { RegistrableKind } from "../domain/member";
import { ImportSection } from "./import-section";
import { PagedTable } from "./paged-table";

const n = (v: number) => v.toLocaleString("pt-BR");
const Dash = () => <span className="text-muted-foreground">—</span>;

/** Lines the import skips, one row per line with everything to fix on it. Open by default: it is what needs action. */
export function ImportErrorsTable({ summary, kind, applied = false, defaultOpen = true }: { summary: ImportSummary; kind: RegistrableKind; applied?: boolean; defaultOpen?: boolean }) {
  if (summary.errors.length === 0) return null;
  const label = (field: string | null) => IMPORT_FIELDS[kind].find((f) => f.key === field)?.label ?? null;
  return (
    <ImportSection
      title={applied ? "Linhas que não foram importadas" : "Linhas que não serão importadas"}
      count={summary.failed}
      defaultOpen={defaultOpen}
      description={`Corrija na planilha, salve de novo e ${applied ? "importe outra vez: quem já entrou não é duplicado" : "gere a revisão outra vez"}. O número é a linha no arquivo, contando o cabeçalho como linha 1.`}
    >
      <PagedTable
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
    </ImportSection>
  );
}

/** Automatic fixes: the row imports anyway, the school just gets to see what was adjusted. */
export function ImportWarningsTable({ summary }: { summary: ImportSummary }) {
  if (summary.warnings.length === 0) return null;
  return (
    <ImportSection title="Ajustes automáticos" count={summary.warningsTotal} description="Estas linhas entram na importação. Conferimos o que foi ajustado para você.">
      <PagedTable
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
    </ImportSection>
  );
}
