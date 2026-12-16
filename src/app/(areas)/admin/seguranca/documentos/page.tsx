import { CircleCheck, Clock, FilePenLine } from "lucide-react";
import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import { DOC_META, documentsOverview, privacyActor, privacyDeps, type DocumentOverview } from "@/modules/privacy";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Documentos" };

const AUDIENCE = { school_admin: "quem administra uma instituição", partner_owner: "quem é dono de um parceiro" } as const;

function DocumentCard({ doc }: { doc: DocumentOverview }) {
  const meta = DOC_META[doc.docType];
  return (
    <Card aria-labelledby={`doc-${doc.docType}`}>
      <CardHeader
        id={`doc-${doc.docType}`}
        title={meta.defaultTitle}
        description={meta.audience ? `Aceite de ${AUDIENCE[meta.audience]}.` : "Aceite de todas as contas."}
        action={
          <ButtonLink href={`/admin/seguranca/documentos/${doc.docType}` as Route} variant="secondary">
            Editar
          </ButtonLink>
        }
      />
      <ul className="flex flex-col gap-2 text-body-md">
        <li className="flex flex-wrap items-center gap-2">
          {doc.current ? (
            <>
              <Badge tone="success" icon={<CircleCheck />}>
                Vigente
              </Badge>
              <span>
                Versão {doc.current.version}, desde {formatDate(doc.current.effectiveAt)} · {formatInteger(doc.current.acceptances)} aceite(s)
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">Nenhuma versão em vigor.</span>
          )}
        </li>
        {doc.scheduled ? (
          <li className="flex flex-wrap items-center gap-2">
            <Badge tone="info" icon={<Clock />}>
              Agendada
            </Badge>
            <span>
              Versão {doc.scheduled.version}, a partir de {formatDate(doc.scheduled.effectiveAt)}
            </span>
          </li>
        ) : null}
        {doc.hasDraft ? (
          <li className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" icon={<FilePenLine />}>
              Rascunho
            </Badge>
            <span>Há um texto salvo ainda não publicado.</span>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}

/** D126 — the four legal documents: version in force, scheduled version and draft of each. Super admin only. */
export default async function DocumentsPage() {
  const actor = privacyActor(await requireActor("admin"));
  const result = await documentsOverview(privacyDeps(), actor);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Documentos" description="Os termos e contratos que as pessoas aceitam. Cada publicação cria uma versão nova; as antigas ficam guardadas." />
      {result.success ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {result.data.map((doc) => (
            <DocumentCard key={doc.docType} doc={doc} />
          ))}
        </div>
      ) : (
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      )}
    </div>
  );
}
