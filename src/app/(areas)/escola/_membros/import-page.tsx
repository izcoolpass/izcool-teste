import type { Route } from "next";
import { requireActor } from "@/modules/identity";
import { ImportWizard, membershipActor, recentImports, type RegistrableKind } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDateTimeShort, formatInteger } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { importMembersAction } from "../actions";
import { memberArea } from "./copy";

/** Stitch 12 — CSV import with a mandatory review (US3.3), plus the latest recorded imports. */
export async function ImportMembersPage({ kind }: { kind: RegistrableKind }) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  const copy = memberArea(kind, t);
  const history = schoolId ? await recentImports({ accountId: actor.accountId }, schoolId, kind) : [];

  return (
    <div className="flex flex-col gap-6">
      <BackLink href={copy.base}>{copy.title}</BackLink>
      <PageHeader
        title={`Importar ${copy.title.toLowerCase()}`}
        description={kind === "student" ? `Até 5.000 ${t.students} por arquivo. Você sempre revisa o que vai mudar antes de gravar.` : `Até 1.000 ${t.employees} por arquivo. Quem sai é desligado na ficha, um de cada vez.`}
      />
      <ImportWizard kind={kind} action={importMembersAction} templateHref={`${copy.base}/importar/modelo` as Route} suspendedHref={`${copy.base}?status=suspended` as Route} listHref={copy.base as Route} terms={t} />
      {history.length > 0 ? (
        <Card aria-labelledby="historico">
          <CardHeader id="historico" title="Últimas importações" />
          <ul className="mt-3 flex flex-col divide-y divide-border text-body-md">
            {history.map((j) => (
              <li key={j.id} className="flex flex-wrap justify-between gap-2 py-3">
                <span>
                  <span className="font-semibold">{j.filename ?? "planilha.csv"}</span>
                  <span className="text-muted-foreground"> · {formatDateTimeShort(j.createdAt)}{j.author ? ` · ${j.author}` : ""} · {j.mode === "full_sync" ? "sincronização total" : "atualizar e incluir"}</span>
                </span>
                <span className="tabular text-muted-foreground">
                  {formatInteger(j.created)} criados · {formatInteger(j.updated)} atualizados · {formatInteger(j.suspended)} suspensos · {formatInteger(j.failed)} com erro
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
