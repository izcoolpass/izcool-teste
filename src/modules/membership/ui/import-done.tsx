import type { Route } from "next";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { ImportSummary } from "../application/imports";
import type { RegistrableKind } from "../domain/member";
import { ImportErrorsTable } from "./import-issues";
import { GuardiansNote } from "./import-summary";

const n = (v: number) => v.toLocaleString("pt-BR");

/** US3.3 step 3 "Importação": what was recorded and what comes next. The review lists stay on step 2. */
export function ImportDone({ summary, kind, listHref, onRestart, terms: t }: { summary: ImportSummary; kind: RegistrableKind; listHref: Route; onRestart: () => void; terms: ClientTerms }) {
  const people = kind === "student" ? t.students : t.employees;
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="success" title="Importação concluída">
        A importação ficou registrada no histórico e na auditoria da {t.org}.
      </Alert>
      <StatGrid columns={4}>
        <StatCard label="Criados" value={n(summary.created)} />
        <StatCard label="Atualizados" value={n(summary.updated)} hint={`${n(summary.unchanged)} já estavam iguais`} />
        <StatCard label="Ignorados por erro" value={n(summary.failed)} hint={`de ${n(summary.total)} linhas`} />
        <StatCard label="Suspensos fora da planilha" value={n(summary.suspended)} hint={summary.suspended > 0 ? "Os dependentes acompanham" : "Ninguém foi suspenso"} />
      </StatGrid>
      <GuardiansNote summary={summary} applied t={t} />
      <Card aria-labelledby="proximos-passos">
        <CardHeader id="proximos-passos" title="O que acontece agora" />
        <ul className="flex list-disc flex-col gap-2 pl-5 text-body-md">
          {summary.created > 0 ? (
            <li>
              {summary.created === 1 ? "O cadastro novo já tem" : `Os ${n(summary.created)} cadastros novos já têm`} carteirinha. Para entrar no app, cada pessoa precisa de um código de ativação: gere os códigos e entregue a cada um.
            </li>
          ) : null}
          {summary.updated > 0 ? <li>Os dados atualizados já aparecem na carteirinha e na lista de {people}.</li> : null}
          {summary.failed > 0 ? <li>Corrija as linhas com erro na planilha e importe de novo: quem já entrou não é duplicado.</li> : null}
          <li>
            Agora são {n(summary.activeAfter)} de {n(summary.memberLimit)} membros ativos no plano.
          </li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {summary.created > 0 ? <ButtonLink href={"/instituicao/codigos" as Route}>Gerar códigos de ativação</ButtonLink> : null}
          <ButtonLink href={listHref} variant="secondary">
            Ver a lista de {people}
          </ButtonLink>
          <Button variant="ghost" onPress={onRestart}>
            Importar outra planilha
          </Button>
        </div>
      </Card>
      <ImportErrorsTable summary={summary} kind={kind} applied defaultOpen={false} />
    </div>
  );
}
