import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { addDays, DOC_META, getDocumentVersion, getDraft, isLegalDocType, LegalBodyEditor, listVersions, MAX_DAYS_AHEAD, privacyActor, privacyDeps, saoPauloToday } from "@/modules/privacy";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { DocumentEditor } from "../_components/document-editor";
import { VersionHistory } from "../_components/version-history";

export const metadata: Metadata = { title: "Editar documento" };

/** D126 — editor of one legal document plus its version history. `tipo` is validated against the known documents. */
export default async function DocumentEditorPage({ params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  if (!isLegalDocType(tipo)) notFound();
  const actor = privacyActor(await requireActor("admin"));
  const deps = privacyDeps();
  const [versions, draft] = await Promise.all([listVersions(deps, actor, tipo), getDraft(deps, actor, tipo)]);
  const back = <BackLink href={"/admin/seguranca/documentos" as Route}>Documentos</BackLink>;
  if (!versions.success || !draft.success) {
    const failed = !versions.success ? versions : !draft.success ? draft : null;
    const message = failed && !failed.success ? failed.error.message : undefined;
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={DOC_META[tipo].defaultTitle} back={back} />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {message}
        </Alert>
      </div>
    );
  }
  const current = versions.data.find((v) => v.status === "vigente") ?? null;
  const scheduled = versions.data.find((v) => v.status === "agendada") ?? null;
  // Without a draft the editor starts from the text in force, so a change is an edit, not a rewrite.
  const base = !draft.data && current ? await getDocumentVersion(deps, actor, tipo, current.version) : null;
  const today = saoPauloToday(new Date());
  const body = draft.data?.body ?? (base?.success ? (base.data.body ?? "") : "");
  const title = draft.data?.title || current?.title || DOC_META[tipo].defaultTitle;
  const draftDay = draft.data?.effectiveOn;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={DOC_META[tipo].defaultTitle} back={back} description="Escreva a nova versão, salve como rascunho ou publique. Uma versão publicada não pode ser alterada." />
      {scheduled ? (
        <Alert tone="info" title={`Versão ${scheduled.version} agendada`}>
          Entra em vigor em {formatDate(scheduled.effectiveAt)}. Para publicar outra antes, cancele o agendamento no histórico.
        </Alert>
      ) : null}
      <Card aria-labelledby="editor">
        <CardHeader id="editor" title="Nova versão" />
        <DocumentEditor
          key={`${versions.data[0]?.version ?? "none"}:${draft.data?.updatedAt ?? ""}`}
          docType={tipo}
          defaultTitle={title}
          defaultEffectiveOn={draftDay && draftDay >= today ? draftDay : today}
          defaultRequiresReacceptance={draft.data?.requiresReacceptance ?? false}
          today={today}
          maxDate={addDays(today, MAX_DAYS_AHEAD)}
          fromDraft={draft.data !== null}
          firstVersion={versions.data.length === 0}
          bodyEditor={<LegalBodyEditor name="body" defaultValue={body} />}
        />
      </Card>
      <Card aria-labelledby="historico">
        <CardHeader id="historico" title="Histórico" description="Clique na versão para ler o texto, a marca de integridade e quem publicou." />
        <VersionHistory docType={tipo} versions={versions.data} />
      </Card>
    </div>
  );
}
