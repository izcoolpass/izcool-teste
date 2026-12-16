"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { DetailsToggle } from "@/shared/ui/details-toggle";
import { ErrorExplanation } from "@/shared/ui/error-details";
import { isMissingFile, useReloadOnMissingFile } from "@/shared/ui/stale-files";
import "./globals.css";

/** Last-resort boundary (the root layout itself failed): plain markup, no providers. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadOnMissingFile(error);
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-background text-foreground">
        <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-5">
          <h1 className="text-headline-sm">Algo deu errado do nosso lado</h1>
          <p className="text-body-lg text-muted-foreground">Tente de novo em instantes. Se continuar, fale com o suporte e informe o código dos detalhes.</p>
          <DetailsToggle>
            <ErrorExplanation digest={error.digest} />
          </DetailsToggle>
          <button type="button" onClick={() => (isMissingFile(error) ? window.location.reload() : reset())} className="h-12 rounded-control bg-brand px-6 font-semibold text-brand-foreground">
            Tentar de novo
          </button>
        </main>
      </body>
    </html>
  );
}
