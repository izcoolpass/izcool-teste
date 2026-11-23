import type { Metadata } from "next";
import { getPublicTerms, privacyDeps } from "@/modules/privacy";
import { BackLink } from "@/shared/ui/navigation";
import { TermsSection } from "./terms-section";

export const metadata: Metadata = { title: "Termos de Uso e Privacidade" };
export const dynamic = "force-dynamic"; // the texts live in the database (D126)

const ORDER = ["termos_uso", "privacidade"] as const;

/** The versions in force, from the same rows whose hashes are stored with each consent (D42). */
export default async function TermsPage({ searchParams }: PageProps<"/termos">) {
  // Opened in another tab from the sign-up form: no "Entrar" link, it would take the person away from the form they are filling.
  const fromSignup = (await searchParams).origem === "cadastro";
  const terms = await getPublicTerms(privacyDeps(), ORDER);
  if (!terms.success) throw new Error(`legal documents unavailable: ${terms.error.code}`);
  return (
    <main id="conteudo" className="mx-auto flex w-full max-w-(--container-app) flex-col gap-8 px-5 py-10">
      {fromSignup ? (
        <p className="text-body-md text-muted-foreground">Você pode fechar esta aba e voltar ao seu cadastro quando terminar de ler.</p>
      ) : (
        <BackLink href="/login">Entrar</BackLink>
      )}
      <h1 className="text-headline-md">Termos de Uso e Privacidade</h1>
      {ORDER.map((type) => {
        const doc = terms.data.effective.find((d) => d.docType === type);
        return doc ? <TermsSection key={type} doc={doc} scheduled={terms.data.scheduled[type] ?? null} fromSignup={fromSignup} /> : null;
      })}
    </main>
  );
}
