"use client";

import * as Sentry from "@sentry/nextjs";
import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/shared/ui/button";
import { DetailsToggle } from "@/shared/ui/details-toggle";
import { ErrorExplanation } from "@/shared/ui/error-details";
import { isMissingFile, useReloadOnMissingFile } from "@/shared/ui/stale-files";
import { SystemPage } from "@/shared/ui/system-page";

/**
 * Route-level error boundary. Shows only the support digest — never the message or stack. The
 * server side of the error is recorded by instrumentation.ts (onRequestError, scrubbed).
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadOnMissingFile(error);
  // A digest means the server already reported it (onRequestError); only browser-side errors are sent from here.
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  return (
    <SystemPage
      icon={<TriangleAlert />}
      tone="danger"
      title="Algo deu errado do nosso lado"
      actions={
        <Button size="lg" block onPress={() => (isMissingFile(error) ? window.location.reload() : reset())}>
          Tentar de novo
        </Button>
      }
    >
      <p>Tente de novo em instantes. Se continuar, abra Mais informações e envie o erro ao suporte.</p>
      <DetailsToggle className="text-left font-normal">
        <ErrorExplanation digest={error.digest} />
      </DetailsToggle>
    </SystemPage>
  );
}
