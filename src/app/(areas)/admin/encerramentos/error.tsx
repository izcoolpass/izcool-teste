"use client";

import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorExplanation } from "@/shared/ui/error-details";

/** Keeps the admin shell when the closure pages fail; shows only the support digest. */
export default function ClosuresError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Alert
      tone="danger"
      title="Não foi possível carregar os encerramentos"
      details={<ErrorExplanation digest={error.digest} />}
      action={
        <Button variant="secondary" onPress={reset}>
          Tentar de novo
        </Button>
      }
    >
      <p>Nada foi alterado. Tente de novo em instantes.</p>
    </Alert>
  );
}
