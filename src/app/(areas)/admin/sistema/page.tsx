import type { Metadata, Route } from "next";
import Link from "next/link";
import { requireActor } from "@/modules/identity";
import { systemReads, systemStatus } from "@/modules/security";
import { APP_VERSION } from "@/shared/config/version";
import { serverEnv } from "@/shared/infrastructure/env";
import { shortCommit } from "@/shared/infrastructure/health/health-check";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { whenLabel } from "../_filters/filter-fields";
import { isSuperAdmin } from "../_filters/viewer";
import { JobsTable } from "./_jobs-table";

export const metadata: Metadata = { title: "Sistema" };

const ENVIRONMENT = { local: "Ambiente local", test: "Teste", production: "Produção" } as const;

function Fact({ label, value, hint, href }: { label: string; value: string; hint: string; href?: Route }) {
  return (
    <Card as="div" className="flex flex-col gap-1">
      <p className="text-label-md text-muted-foreground">{label}</p>
      <p className="tabular text-title-md">{value}</p>
      <p className="text-body-md text-muted-foreground">{hint}</p>
      {href ? (
        <Link href={href} className="mt-auto inline-flex min-h-11 items-center self-start font-semibold text-brand-text hover:underline">
          Ver os eventos
        </Link>
      ) : null}
    </Card>
  );
}

/** D173 — is the platform itself well: version, daily jobs, e-mail queue and errors. Read only. */
export default async function SystemPage() {
  const actor = await requireActor("admin");
  const result = await systemStatus(systemReads, { accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) });
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Sistema" />
        <Alert tone="danger" title="Só o super admin vê esta tela">{result.error.message}</Alert>
      </div>
    );
  }
  const { jobs, emails, week } = result.data;
  const env = serverEnv();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Sistema" description="A versão no ar, as tarefas diárias, a fila de e-mails e os erros da semana." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Fact label="Versão no ar" value={APP_VERSION} hint={`${ENVIRONMENT[env.APP_ENV]} · código ${shortCommit(env.VERCEL_GIT_COMMIT_SHA)}`} />
        <Fact
          label="E-mails na fila"
          value={formatInteger(emails.waiting)}
          hint={`${emails.oldestWaitingAt ? `O mais antigo é de ${whenLabel(emails.oldestWaitingAt)}.` : "Nenhum esperando."} Não entregues em 30 dias: ${formatInteger(emails.failed)}.`}
        />
        <Fact label="Erros do servidor em 7 dias" value={formatInteger(week.errors)} hint={`Enviados ao suporte por usuários: ${formatInteger(week.reports)}.`} href={"/admin/seguranca?kind=app.error" as Route} />
        <Fact label="Eventos críticos em 7 dias" value={formatInteger(week.critical)} hint="Ainda não verificados." href={"/admin/seguranca?severity=critical" as Route} />
      </div>
      <Card aria-labelledby="tarefas">
        <CardHeader id="tarefas" title="Tarefas diárias" description="Rodam sozinhas uma vez por dia. Uma falha é avisada por e-mail; mais de 26 horas sem dar certo aparece como atrasada." />
        <JobsTable rows={jobs} retentionOn={env.RETENTION_CRON_ENABLED === "on"} now={new Date()} />
      </Card>
    </div>
  );
}
