import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getScheduledVersion, isLegalDocType, privacyDeps, DOC_META } from "@/modules/privacy";
import { BackLink } from "@/shared/ui/navigation";
import { TermsSection } from "../terms-section";

export const metadata: Metadata = { title: "Nova versão dos termos" };
export const dynamic = "force-dynamic";

/** Public, read-only preview of a scheduled version of a public document. Anything else is a 404. */
export default async function NextVersionPage({ searchParams }: PageProps<"/termos/proxima">) {
  const { doc: raw, origem } = await searchParams;
  const fromSignup = origem === "cadastro";
  const type = typeof raw === "string" && isLegalDocType(raw) && DOC_META[raw].isPublic ? raw : null;
  if (!type) notFound();
  const result = await getScheduledVersion(privacyDeps(), type);
  if (!result.success) notFound();
  const scheduled = result.data;
  if (!scheduled) notFound();
  return (
    <main id="conteudo" className="mx-auto flex w-full max-w-(--container-app) flex-col gap-8 px-5 py-10">
      <BackLink href={fromSignup ? "/termos?origem=cadastro" : "/termos"}>Termos de Uso e Privacidade</BackLink>
      <h1 className="text-headline-md">Nova versão dos documentos</h1>
      <TermsSection doc={scheduled} />
    </main>
  );
}
