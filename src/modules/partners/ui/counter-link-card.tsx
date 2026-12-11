"use client";

import { Link2, RefreshCw } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import type { CounterLinkView } from "../application/read-models";
import { CopyButton } from "./copy-button";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Runs a no-field action, closes the dialog and toasts on success; the error stays where the user is looking. */
function useLinkAction(action: Action, success: string, close: () => void) {
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      close();
      toast.success(success);
    }
    return result;
  }, null);
  return { state, pending, send: () => startTransition(() => run(new FormData())) };
}

/**
 * D139 — the store's counter link, on top of Atendentes. The owner reads and copies it any time (the code
 * is not the secret: the store code is, D159). Rotating it stops the old link and switches off every device.
 */
export function CounterLinkCard({ link, url, actions }: { link: CounterLinkView | null; url: string | null; actions: { create: Action; rotate: Action } }) {
  const [confirming, setConfirming] = useState(false);
  const create = useLinkAction(actions.create, "Link criado.", () => undefined);
  const rotate = useLinkAction(actions.rotate, "Link trocado.", () => setConfirming(false));
  return (
    <Card aria-labelledby="link-balcao">
      <CardHeader
        id="link-balcao"
        title="Link do balcão"
        description="O atendente abre este link no computador ou celular do balcão, sem acessar o painel da loja. Na primeira vez, o aparelho pede o código da loja; depois, cada atendente entra com o próprio PIN."
        action={link ? <Button variant="secondary" size="sm" onPress={() => setConfirming(true)}><RefreshCw aria-hidden /> Trocar link</Button> : <Button size="sm" loading={create.pending} onPress={create.send}><Link2 aria-hidden /> Criar link</Button>}
      />
      <FormError state={create.state} title="Não foi possível criar o link" />
      {link && url ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input readOnly aria-label="Link do balcão" value={url} onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-control border border-border bg-subtle px-3 font-mono text-body-md" />
          <CopyButton text={url} label="Copiar link" done="Link copiado." />
        </div>
      ) : (
        <p className="text-body-md text-muted-foreground">Esta loja ainda não tem um link. Crie um para o balcão funcionar fora do painel.</p>
      )}
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Trocar o link do balcão?"
        description="O link atual deixa de abrir e todos os aparelhos ligados a ele saem do balcão. Envie o link novo aos atendentes; em cada aparelho, alguém digita o código da loja de novo."
        confirmLabel="Trocar link"
        pending={rotate.pending}
        onConfirm={rotate.send}
      >
        <FormError state={rotate.state} title="Não foi possível trocar o link" />
      </ConfirmDialog>
    </Card>
  );
}
