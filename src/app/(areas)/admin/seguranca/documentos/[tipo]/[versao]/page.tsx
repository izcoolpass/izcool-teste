import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { DOC_META, getDocumentVersion, isLegalDocType, LegalText, privacyActor, privacyDeps } from "@/modules/privacy";
import { Alert } from "@/shared/ui/alert";
import { Card } from "@/shared/ui/card";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Versão do documento" };

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** D126 — one stored version, read-only: rendered text, integrity hash, who published and the dates. */
export default async function DocumentVersionPage({ params }: { params: Promise<{ tipo: string; versao: string }> }) {
  const { tipo, versao } = await params;
  if (!isLegalDocType(tipo)) notFound();
  const actor = privacyActor(await requireActor("admin"));
  const result = await getDocumentVersion(privacyDeps(), actor, tipo, decode(versao));
  if (!result.success) {
    if (result.error.code === "NOT_FOUND") notFound();
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={DOC_META[tipo].defaultTitle} back={<BackLink href={`/admin/seguranca/documentos/${tipo}` as Route}>{DOC_META[tipo].defaultTitle}</BackLink>} />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const v = result.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={v.title ?? DOC_META[tipo].defaultTitle} eyebrow={`Versão ${v.version}`} back={<BackLink href={`/admin/seguranca/documentos/${tipo}` as Route}>{DOC_META[tipo].defaultTitle}</BackLink>} />
      <Card aria-label="Dados da versão">
        <dl className="grid gap-4 text-body-md sm:grid-cols-2">
          <div>
            <dt className="text-label-sm text-muted-foreground">Vigente desde</dt>
            <dd>{formatDate(v.effectiveAt)}</dd>
          </div>
          <div>
            <dt className="text-label-sm text-muted-foreground">Publicada em</dt>
            <dd>
              {formatDateTimeShort(v.publishedAt)}
              {v.publishedByName ? `, por ${v.publishedByName}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm text-muted-foreground">Novo aceite</dt>
            <dd>{v.requiresReacceptance ? "Pedido de quem aceitou a versão anterior" : "Não pedido"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-label-sm text-muted-foreground">Marca de integridade (SHA-256)</dt>
            <dd className="tabular break-all text-label-sm">{v.bodyHash}</dd>
          </div>
        </dl>
      </Card>
      <Card aria-label="Texto">
        {v.body === null ? (
          <Alert tone="warning" title="Texto não recuperado">
            Esta versão é anterior ao editor e o texto não foi guardado. Só a marca de integridade existe.
          </Alert>
        ) : (
          <LegalText body={v.body} headingOffset={1} />
        )}
      </Card>
    </div>
  );
}
