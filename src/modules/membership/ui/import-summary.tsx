import { brand } from "@/shared/config/brand";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { ImportSummary } from "../application/imports";
import type { RegistrableKind } from "../domain/member";
import { ImportErrorsTable, ImportWarningsTable } from "./import-issues";
import { ImportPeople } from "./import-people";

const n = (v: number) => v.toLocaleString("pt-BR");

const blockedCopy = (t: ClientTerms): Record<NonNullable<ImportSummary["blocked"]>, { title: string; text: string }> => ({
  over_limit: { title: "Passaria do limite do plano", text: `Com esta planilha a ${t.org} ficaria acima do limite de membros ativos. Encerre vínculos antigos ou fale com o ${brand.name}.` },
  errors_in_full_sync: { title: "A sincronização total não roda com erros", text: "Corrija as linhas abaixo e gere a prévia de novo, ou use “atualizar e incluir”, que importa o resto e ignora as linhas com erro." },
  nothing_to_do: { title: "Nada a importar", text: "Todos os cadastros desta planilha já estão iguais no sistema." },
});

/** D135: how many guardians the sheet links, and to what. Counts only; the addresses stay masked in the lists below. */
function GuardiansNote({ summary, applied, t }: { summary: ImportSummary; applied: boolean; t: ClientTerms }) {
  const g = summary.guardians;
  if (g.links === 0 && g.skipped === 0) return null;
  return (
    <Alert tone="info" title={`Responsáveis: ${n(g.toExisting)} ${applied ? "ligados" : "serão ligados"} a contas existentes, ${n(g.toInvite)} ${applied ? "receberam" : "receberão"} convite`}>
      {n(g.links)} {g.links === 1 ? "vínculo" : "vínculos"} com {t.students}. Irmãos com o mesmo e-mail ficam sob um só login, e quem tem vários filhos recebe um só e-mail.
      {g.skipped > 0 ? ` ${n(g.skipped)} ${g.skipped === 1 ? "vínculo não pôde" : "vínculos não puderam"} ser criado${g.skipped === 1 ? "" : "s"}: confira na ficha do ${t.student}.` : ""}
    </Alert>
  );
}

/** US3.3 summary: counts, who is created and updated, automatic fixes, lines with errors, and who a full sync would suspend. */
export function ImportSummaryView({ summary, kind, applied, suspendedHref, terms: t }: { summary: ImportSummary; kind: RegistrableKind; applied: boolean; suspendedHref: string; terms: ClientTerms }) {
  const blocked = blockedCopy(t);
  return (
    <div className="flex flex-col gap-4">
      {summary.blocked && !applied ? <Alert tone="danger" title={blocked[summary.blocked].title}>{blocked[summary.blocked].text}</Alert> : null}
      <StatGrid columns={4}>
        <StatCard label={applied ? "Criados" : "Serão criados"} value={n(summary.created)} />
        <StatCard label={applied ? "Atualizados" : "Serão atualizados"} value={n(summary.updated)} hint={`${n(summary.unchanged)} já estavam iguais`} />
        <StatCard label="Suspensos na planilha" value={n(summary.suspendedInFile)} hint="Continuam suspensos" />
        <StatCard label="Linhas com erro" value={n(summary.failed)} hint={`de ${n(summary.total)} linhas`} />
      </StatGrid>
      {summary.suspendedInFile > 0 ? (
        <Alert
          tone="warning"
          title={`${n(summary.suspendedInFile)} ${summary.suspendedInFile === 1 ? "cadastro suspenso continua" : "cadastros suspensos continuam"} suspenso${summary.suspendedInFile === 1 ? "" : "s"}`}
          details={
            <>
              <p>
                Se algum deve voltar, reative manualmente na ficha: {summary.suspendedInFileSample.join(", ")}
                {summary.suspendedInFile > summary.suspendedInFileSample.length ? ` e mais ${n(summary.suspendedInFile - summary.suspendedInFileSample.length)}` : ""}.
              </p>
              <a href={suspendedHref} className="font-semibold text-brand-text underline underline-offset-2">Ver os suspensos</a>
            </>
          }
        >
          A importação nunca reativa ninguém.{" "}
          {summary.suspendedUpdated > 0 ? `${n(summary.suspendedUpdated)} ${applied ? "tiveram" : "terão"} os dados atualizados, sem mudar a situação.` : "Os dados deles não foram alterados."}
        </Alert>
      ) : null}
      {summary.closed > 0 ? (
        <Alert tone="info" title={`${n(summary.closed)} ${summary.closed === 1 ? "cadastro encerrado ficou" : "cadastros encerrados ficaram"} como estava`}>
          Matrícula cancelada, formado ou desligado não volta por importação.
        </Alert>
      ) : null}
      {summary.suspended > 0 ? (
        <Alert tone="warning" title={`${n(summary.suspended)} ${summary.suspended === 1 ? t.student : t.students} fora da planilha ${applied ? (summary.suspended === 1 ? "foi suspenso" : "foram suspensos") : (summary.suspended === 1 ? "será suspenso" : "serão suspensos")}`}>
          Os dependentes acompanham. {summary.suspendedSample.join(", ")}
          {summary.suspended > summary.suspendedSample.length ? ` e mais ${n(summary.suspended - summary.suspendedSample.length)}.` : "."}
        </Alert>
      ) : null}
      <GuardiansNote summary={summary} applied={applied} t={t} />
      <p className="text-body-md text-muted-foreground">
        Depois da importação: {n(summary.activeAfter)} de {n(summary.memberLimit)} membros ativos no plano.
      </p>
      <ImportPeople summary={summary} kind={kind} applied={applied} />
      <ImportWarningsTable summary={summary} />
      <ImportErrorsTable summary={summary} kind={kind} />
    </div>
  );
}
