"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorExplanation } from "@/shared/ui/error-details";
import { isMissingFile, useReloadOnMissingFile } from "@/shared/ui/stale-files";

export type AreaErrorProps = { error: Error & { digest?: string }; reset: () => void };

/**
 * Keeps the area shell and its navigation on screen when a page of the area fails. "Tentar de novo"
 * fetches the page from the server again before resetting: `reset` alone would re-render the same
 * failed server payload.
 */
export function AreaError({ error, reset, where }: AreaErrorProps & { where: string }) {
  const router = useRouter();
  useReloadOnMissingFile(error);
  const retry = () =>
    isMissingFile(error)
      ? window.location.reload()
      : startTransition(() => {
          router.refresh();
          reset();
        });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8">
      <Alert
        tone="danger"
        title="Não foi possível carregar esta página"
        details={<ErrorExplanation digest={error.digest} />}
        action={
          <Button variant="secondary" onPress={retry}>
            Tentar de novo
          </Button>
        }
      >
        <p>Algo deu errado ao abrir esta página {where}. Seus dados não foram alterados. Tente de novo em instantes.</p>
      </Alert>
    </div>
  );
}
