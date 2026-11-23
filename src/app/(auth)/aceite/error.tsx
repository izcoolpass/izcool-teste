"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorExplanation } from "@/shared/ui/error-details";

export default function AcceptanceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="danger" title="Não foi possível carregar os documentos" details={<ErrorExplanation digest={error.digest} />}>
        Tente de novo em instantes.
      </Alert>
      <Button size="lg" block onPress={reset}>
        Tentar de novo
      </Button>
    </div>
  );
}
