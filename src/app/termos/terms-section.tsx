import Link from "next/link";
import { DOC_META, LegalText, type DocumentVersion } from "@/modules/privacy";
import { formatDate } from "@/shared/ui/format";

export const ANCHOR = { termos_uso: "termos", privacidade: "privacidade" } as const;

/** One legal document: title, version date, optional "next version" notice and the text. */
export function TermsSection({ doc, scheduled, fromSignup = false }: { doc: DocumentVersion; scheduled?: DocumentVersion | null; /** Opened from the sign-up form: the next-version link keeps that context. */ fromSignup?: boolean }) {
  const id = doc.docType === "termos_uso" ? ANCHOR.termos_uso : ANCHOR.privacidade;
  return (
    <section id={id} aria-labelledby={`${doc.docType}-title`} className="flex flex-col gap-3">
      <h2 id={`${doc.docType}-title`} className="text-title-md">
        {doc.title ?? DOC_META[doc.docType].defaultTitle}
      </h2>
      <p className="text-label-sm font-normal text-muted-foreground">Versão de {formatDate(doc.effectiveAt)}</p>
      {scheduled ? (
        <p className="text-body-md">
          Nova versão vigente a partir de {formatDate(scheduled.effectiveAt)}.{" "}
          <Link href={`/termos/proxima?doc=${doc.docType}${fromSignup ? "&origem=cadastro" : ""}`} className="inline-flex min-h-11 items-center font-semibold text-brand-text">
            Ler a nova versão
          </Link>
        </p>
      ) : null}
      <LegalText body={doc.body ?? ""} headingOffset={1} />
    </section>
  );
}
